import Anthropic, {
  APIConnectionError,
  APIError,
  AuthenticationError,
  BadRequestError,
  PermissionDeniedError,
  RateLimitError,
} from '@anthropic-ai/sdk';
import { LlmError, type ILlmClient, type LlmRequest, type LlmResponse } from '@app/core';

type CreateParams = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;
type BetaMessage = Anthropic.Beta.Messages.BetaMessage;

/** The one SDK call we use; tests pass a fake, production the SDK's `beta.messages`. */
export type ClaudeTransport = (params: CreateParams) => Promise<BetaMessage>;

export const DEFAULT_CLAUDE_MODEL = 'claude-opus-5-5';
/** Server-side refusal fallback (`fallbacks: "default"`) needs this beta. */
export const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

export type ClaudeEffort = 'low' | 'medium' | 'high';

export interface ClaudeClientOptions {
  apiKey: string;
  model?: string;
  /** Opus 5.5 always thinks; effort is the only dial (API default `medium`). */
  effort?: ClaudeEffort;
  timeoutMs?: number;
  /** SDK retries on 429/5xx/connection errors before we see them. */
  maxRetries?: number;
}

/**
 * `ILlmClient` on the Claude API (official SDK). Every request opts into
 * server-side refusal fallbacks; a refusal from the whole chain, a cut-off
 * answer or an empty answer becomes an `LlmError`. The API key is never logged.
 */
export class ClaudeClient implements ILlmClient {
  readonly model: string;
  private readonly effort: ClaudeEffort | undefined;
  private readonly transport: ClaudeTransport;

  constructor(options: ClaudeClientOptions, transport?: ClaudeTransport) {
    this.model = options.model ?? DEFAULT_CLAUDE_MODEL;
    this.effort = options.effort;
    if (transport) {
      this.transport = transport;
    } else {
      const sdk = new Anthropic({
        apiKey: options.apiKey,
        timeout: options.timeoutMs ?? 60_000,
        maxRetries: options.maxRetries ?? 2,
      });
      this.transport = (params) => sdk.beta.messages.create(params);
    }
  }

  async complete(request: LlmRequest): Promise<LlmResponse> {
    const params: CreateParams = {
      model: this.model,
      max_tokens: request.maxTokens,
      system: request.system,
      messages: [{ role: 'user', content: request.prompt }],
      betas: [FALLBACK_BETA],
      fallbacks: 'default',
      ...(this.effort === undefined ? {} : { output_config: { effort: this.effort } }),
    };
    let response: BetaMessage;
    try {
      response = await this.transport(params);
    } catch (error) {
      throw ClaudeClient.mapError(error);
    }
    return ClaudeClient.read(response);
  }

  /** Stop reason first, then the text blocks. */
  static read(response: BetaMessage): LlmResponse {
    if (response.stop_reason === 'refusal') {
      const category = response.stop_details?.category ?? 'unknown';
      throw new LlmError('refusal', `Model declined (category ${category})`);
    }
    if (response.stop_reason === 'max_tokens') {
      throw new LlmError('truncated', 'Answer was cut off at max_tokens');
    }
    const text = response.content
      .flatMap((block) => (block.type === 'text' ? [block.text] : []))
      .join('')
      .trim();
    if (text === '') throw new LlmError('invalid', 'Model returned no text');
    return { text, model: response.model };
  }

  static mapError(error: unknown): LlmError {
    if (error instanceof LlmError) return error;
    if (error instanceof RateLimitError) return new LlmError('rate_limited', 'Rate limited', error);
    if (error instanceof APIConnectionError) {
      return new LlmError('unavailable', 'Could not reach the Claude API', error);
    }
    if (
      error instanceof AuthenticationError ||
      error instanceof PermissionDeniedError ||
      error instanceof BadRequestError
    ) {
      return new LlmError(
        'invalid',
        `Claude API rejected the request (${String(error.status)})`,
        error,
      );
    }
    if (error instanceof APIError) {
      const status: unknown = error.status;
      const code = typeof status === 'number' ? status : 0;
      return code >= 500
        ? new LlmError('unavailable', `Claude API error ${String(code)}`, error)
        : new LlmError('invalid', `Claude API error ${String(code)}`, error);
    }
    return new LlmError('unavailable', 'Unexpected Claude client failure', error);
  }
}

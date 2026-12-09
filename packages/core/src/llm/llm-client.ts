import { AppError } from '../errors/index.js';

/** One single-turn completion request (no tools, no history). */
export interface LlmRequest {
  /** Operator instructions. */
  system: string;
  /** The user turn. */
  prompt: string;
  /** Upper bound on output tokens (thinking included where the model thinks). */
  maxTokens: number;
}

export interface LlmResponse {
  text: string;
  /** Model that actually answered (a server-side fallback may differ from the requested one). */
  model: string;
}

/**
 * Vendor-neutral text completion (`TOKENS.LlmClient`). Production:
 * `ClaudeClient` (@app/llm); tests: a scripted fake. Throws `LlmError`.
 */
export interface ILlmClient {
  complete(request: LlmRequest): Promise<LlmResponse>;
}

export type LlmErrorKind = 'refusal' | 'truncated' | 'rate_limited' | 'unavailable' | 'invalid';

/** A failed completion; `retryable` tells a queue job whether a later attempt can succeed. */
export class LlmError extends AppError {
  readonly kind: LlmErrorKind;
  readonly retryable: boolean;

  constructor(kind: LlmErrorKind, message: string, cause?: unknown) {
    super(message, 502, { code: `LLM_${kind.toUpperCase()}`, cause, expose: false });
    this.kind = kind;
    this.retryable = kind === 'rate_limited' || kind === 'unavailable';
  }
}

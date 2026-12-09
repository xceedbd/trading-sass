import { APIConnectionError, APIError } from '@anthropic-ai/sdk';
import { LlmError } from '@app/core';
import { describe, expect, it } from 'vitest';
import {
  ClaudeClient,
  DEFAULT_CLAUDE_MODEL,
  FALLBACK_BETA,
  type ClaudeTransport,
} from '../claude-client.js';

type Params = Parameters<ClaudeTransport>[0];
type Message = Awaited<ReturnType<ClaudeTransport>>;

const message = (over: Record<string, unknown>): Message =>
  ({
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: DEFAULT_CLAUDE_MODEL,
    stop_reason: 'end_turn',
    stop_details: null,
    content: [],
    usage: { input_tokens: 10, output_tokens: 20 },
    ...over,
  }) as unknown as Message;

const recording = (reply: Message | Error): { calls: Params[]; transport: ClaudeTransport } => {
  const calls: Params[] = [];
  return {
    calls,
    transport: (params) => {
      calls.push(params);
      return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply);
    },
  };
};

const request = { system: 'sys', prompt: 'explain', maxTokens: 4_000 };

describe('ClaudeClient', () => {
  it('sends one user turn with server-side fallbacks and joins the text blocks', async () => {
    const { calls, transport } = recording(
      message({
        content: [
          { type: 'thinking', thinking: '', signature: 's' },
          { type: 'text', text: 'Buy at ' },
          { type: 'text', text: '1.0851. ' },
        ],
      }),
    );
    const client = new ClaudeClient({ apiKey: 'k', effort: 'low' }, transport);
    await expect(client.complete(request)).resolves.toEqual({
      text: 'Buy at 1.0851.',
      model: DEFAULT_CLAUDE_MODEL,
    });
    expect(calls[0]).toEqual({
      model: DEFAULT_CLAUDE_MODEL,
      max_tokens: 4_000,
      system: 'sys',
      messages: [{ role: 'user', content: 'explain' }],
      betas: [FALLBACK_BETA],
      fallbacks: 'default',
      output_config: { effort: 'low' },
    });
  });

  it('reports the model that answered (a fallback may serve the request)', async () => {
    const { transport } = recording(
      message({ model: 'claude-opus-5', content: [{ type: 'text', text: 'ok' }] }),
    );
    const client = new ClaudeClient({ apiKey: 'k', model: 'claude-sonnet-5-5' }, transport);
    await expect(client.complete(request)).resolves.toEqual({ text: 'ok', model: 'claude-opus-5' });
  });

  it.each([
    [
      message({ stop_reason: 'refusal', stop_details: { type: 'refusal', category: 'cyber' } }),
      'refusal',
    ],
    [
      message({ stop_reason: 'max_tokens', content: [{ type: 'text', text: 'half' }] }),
      'truncated',
    ],
    [message({ content: [] }), 'invalid'],
  ])('turns a stop reason or empty answer into LlmError (%#)', async (reply, kind) => {
    const client = new ClaudeClient({ apiKey: 'k' }, recording(reply).transport);
    await expect(client.complete(request)).rejects.toMatchObject({ kind, retryable: false });
  });

  it.each([
    [APIError.generate(429, { type: 'error' }, 'slow', new Headers()), 'rate_limited', true],
    [APIError.generate(529, { type: 'error' }, 'busy', new Headers()), 'unavailable', true],
    [new APIConnectionError({ message: 'down' }), 'unavailable', true],
    [APIError.generate(401, { type: 'error' }, 'bad key', new Headers()), 'invalid', false],
    [APIError.generate(400, { type: 'error' }, 'bad', new Headers()), 'invalid', false],
  ])('maps SDK errors (%#)', async (error, kind, retryable) => {
    const client = new ClaudeClient({ apiKey: 'k' }, recording(error).transport);
    const failure = await client.complete(request).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(LlmError);
    expect(failure).toMatchObject({ kind, retryable });
  });
});

import type { ILlmClient, LlmRequest, LlmResponse } from '@app/core';

/** Scripted ILlmClient: answers in order, records each request. */
export class FakeLlm implements ILlmClient {
  readonly requests: LlmRequest[] = [];

  constructor(private readonly answers: (string | Error)[]) {}

  complete(request: LlmRequest): Promise<LlmResponse> {
    this.requests.push(request);
    const next = this.answers.shift();
    if (next === undefined) return Promise.reject(new Error('no scripted answer'));
    if (next instanceof Error) return Promise.reject(next);
    return Promise.resolve({ text: next, model: 'fake-model' });
  }
}

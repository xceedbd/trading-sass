/**
 * Error thrown for invalid engine input or config. The engine is a pure
 * package with no dependency on `@app/core` (which pulls in Express/pino), so
 * callers in the API/worker map this to an `AppError` at their boundary.
 */
export class EngineError extends Error {
  constructor(
    readonly code: 'ENGINE_INVALID_INPUT' | 'ENGINE_INVALID_CONFIG',
    message: string,
  ) {
    super(message);
    this.name = 'EngineError';
  }
}

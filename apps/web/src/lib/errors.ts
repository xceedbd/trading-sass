import { ApiClientError } from './api/api-client';

/** A message that is safe to show to the user for any thrown value. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiClientError) return error.message;
  return 'Something went wrong. Please try again.';
}

export function errorCode(error: unknown): string | null {
  return error instanceof ApiClientError ? error.code : null;
}

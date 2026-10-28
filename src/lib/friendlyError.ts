import { isNetworkError } from '@/lib/apiFetch';
import { getErrorMessage } from '@/lib/errors';

/** Technical text a customer must never read as an explanation. */
const TECHNICAL = /failed to fetch|networkerror|load failed|network request failed|unexpected token|invalid json|non-json|empty response|timed out|aborted|fetch failed/i;

/**
 * One customer-facing message for any failure (FIX-02 §3.9). Network and
 * parse failures become `error.network`; a server message that reads as a
 * sentence (ends in . or !) is shown as is; anything else gets the fallback.
 */
export function friendlyErrorMessage(err: unknown, t: (k: string) => string, fallbackKey = 'error.generic'): string {
  if (isNetworkError(err)) return t('error.network');
  const message = getErrorMessage(err).trim();
  if (!message || TECHNICAL.test(message)) return message && !TECHNICAL.test(message) ? message : (TECHNICAL.test(message) ? t('error.network') : t(fallbackKey));
  return /[.!।]$/.test(message) ? message : t(fallbackKey);
}

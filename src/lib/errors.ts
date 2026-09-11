/**
 * Extract a human-readable message from an unknown thrown value.
 *
 * Under TypeScript strict mode `catch` bindings are typed `unknown`, so error
 * handlers should route through this helper instead of assuming `.message`.
 */
export function getErrorMessage(err: unknown, fallback = ''): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  if (err && typeof err === 'object' && 'message' in err) {
    const message = (err as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  return fallback;
}

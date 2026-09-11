/** Generate a unique event ID for deduplication between client-side pixel and server-side CAPI */
export function generateEventId(): string {
  // Use crypto.randomUUID if available for better uniqueness
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).substring(2, 10);
  const rand2 = Math.random().toString(36).substring(2, 6);
  return `${ts}_${rand}${rand2}`;
}

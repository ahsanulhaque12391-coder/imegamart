const CONSENT_KEY = 'imegamart_cookie_consent';

export type ConsentStatus = 'accepted' | 'declined' | null;

export function getConsentStatus(): ConsentStatus {
  try {
    const val = localStorage.getItem(CONSENT_KEY);
    if (val === 'accepted' || val === 'declined') return val;
    return null;
  } catch {
    return null;
  }
}

export function setConsentStatus(status: 'accepted' | 'declined'): void {
  localStorage.setItem(CONSENT_KEY, status);
}

/** Essential tracking (PageView, Purchase) always allowed. Returns true unless explicitly declined for personalization. */
export function hasTrackingConsent(): boolean {
  return getConsentStatus() !== 'declined';
}

/** Check if full personalization/ads tracking is consented */
export function hasFullTrackingConsent(): boolean {
  return getConsentStatus() === 'accepted';
}

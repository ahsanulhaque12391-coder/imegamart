import { describe, it, expect, vi } from 'vitest';

describe('trackingConfigReady', () => {
  it('waits for the API on a first visit, and asks only once', async () => {
    localStorage.clear();
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ fbPixelId: '1686401559576057' }) });
    vi.stubGlobal('fetch', fetchMock);
    const { trackingConfigReady, loadTrackingConfigFromApi } = await import('@/lib/trackingConfig');
    const [a] = await Promise.all([trackingConfigReady(), loadTrackingConfigFromApi()]);
    expect(a.fbPixelId).toBe('1686401559576057');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});

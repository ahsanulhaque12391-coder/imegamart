import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

/**
 * publicSettingValue() lives in PHP (public/api/utils/public_settings.php). It
 * is pure, so it is exercised through the PHP CLI when one is installed; the
 * suite skips (not passes) without it.
 */
const util = path.resolve(__dirname, '../../public/api/utils/public_settings.php').replace(/\\/g, '/');
const hasPhp = spawnSync('php', ['-v'], { encoding: 'utf8' }).status === 0;

function run(key: string, value: Record<string, unknown>): Record<string, unknown> {
  const script = `require '${util}'; echo json_encode(publicSettingValue(${JSON.stringify(key)}, json_decode(${JSON.stringify(JSON.stringify(value))}, true)));`;
  const out = spawnSync('php', ['-r', script], { encoding: 'utf8' });
  if (out.status !== 0) throw new Error(out.stderr || out.stdout);
  return JSON.parse(out.stdout);
}

describe.skipIf(!hasPhp)('publicSettingValue (PHP)', () => {
  it('strips every tracking secret and keeps the public ids', () => {
    const out = run('tracking_config', {
      gtmId: 'GTM-X', fbPixelId: '123', ga4Id: 'G-ABC',
      fbAccessToken: 'secret-a', tiktokAccessToken: 'secret-b', ga4ApiSecret: 'secret-c',
      metaTestEventCode: 'TEST1', tiktokTestEventCode: 'TEST2',
    });
    expect(out).toEqual({ gtmId: 'GTM-X', fbPixelId: '123', ga4Id: 'G-ABC' });
  });

  it('strips the admin path and the sheet webhook from site_branding', () => {
    const out = run('site_branding', { siteName: 'I Mega Mart', adminPath: '/secret-admin', googleSheetWebhookUrl: 'https://script.google.com/x' });
    expect(out).toEqual({ siteName: 'I Mega Mart' });
  });

  it('leaves other settings untouched', () => {
    expect(run('delivery_charges', { insideDhaka: 70, outsideDhaka: 130 })).toEqual({ insideDhaka: 70, outsideDhaka: 130 });
  });
});

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { PHOTO_SIZES, PHOTO_WIDTHS } from '@/lib/productPhoto';

describe('product photo', () => {
  it('is asked for the same way by boot.php and the gallery, so it downloads once', () => {
    const boot = readFileSync('public/boot.php', 'utf8');
    expect(boot).toContain(`bootSrcset($photo, ${Math.max(...PHOTO_WIDTHS)})`);
    expect(boot).toContain(`'${PHOTO_SIZES}'`);
  });
});

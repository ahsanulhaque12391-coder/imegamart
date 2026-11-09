import { describe, expect, it } from 'vitest';
import { describedVariants, withImageParams } from '@/components/ui/optimized-image';

describe('resizing a remote image URL', () => {
  it('keeps the query it already had — the bug that broke every hero image', () => {
    // Stored shape: w comes FIRST. The old regex stripped '?w=1920', leaving
    // '&q=80' with no '?' in front of it, so the appended '?w=...' landed
    // after it and '&q=80' became part of the PATH. Unsplash answered 404.
    const stored = 'https://images.unsplash.com/photo-1607082348824-0a96f2a4b9da?w=1920&q=80';
    const out = withImageParams(stored, 1280, 75);
    const url = new URL(out);
    expect(url.pathname).toBe('/photo-1607082348824-0a96f2a4b9da');
    expect(url.searchParams.get('w')).toBe('1280');
    expect(url.searchParams.get('q')).toBe('75');
    expect(url.searchParams.get('auto')).toBe('format');
    expect(out).not.toContain('&q=80?');
  });

  it('adds a query to a URL that had none', () => {
    const url = new URL(withImageParams('https://images.unsplash.com/photo-abc', 800, 80));
    expect(url.pathname).toBe('/photo-abc');
    expect(url.searchParams.get('w')).toBe('800');
  });

  it('preserves unrelated parameters instead of dropping them', () => {
    const url = new URL(withImageParams('https://images.unsplash.com/p?fit=crop&w=100&ixid=abc', 400, 75));
    expect(url.searchParams.get('fit')).toBe('crop');
    expect(url.searchParams.get('ixid')).toBe('abc');
    expect(url.searchParams.get('w')).toBe('400');
  });

  it('returns anything it cannot parse untouched, rather than mangling it', () => {
    expect(withImageParams('/local/photo.jpg', 400, 75)).toBe('/local/photo.jpg');
  });
});

describe('self-describing image URLs (lossless WebP pipeline)', () => {
  it('leaves plain and external URLs exactly as they were', () => {
    expect(describedVariants('/fixture-images/earbuds.jpg')).toEqual({});
    expect(describedVariants('https://cdn.example.com/a.jpg?iw=800&ih=600&v=480')).toEqual({});
    expect(describedVariants('//cdn.example.com/a.jpg?iw=800&ih=600&v=480')).toEqual({});
  });

  it('builds srcset from the derivatives next to a JPEG that is still served', () => {
    expect(describedVariants('/uploads/products/a.jpg?iw=1920&ih=1080&v=480,960')).toEqual({
      srcSet: '/uploads/products/a.w480.webp 480w, /uploads/products/a.w960.webp 960w, /uploads/products/a.jpg 1920w',
      width: 1920,
      height: 1080,
    });
  });

  it('lists the 320 width first so product cards pick the lightest file', () => {
    expect(describedVariants('/uploads/products/a.webp?iw=1200&ih=1500&v=480,960,320').srcSet)
      .toBe('/uploads/products/a.w320.webp 320w, /uploads/products/a.w480.webp 480w, /uploads/products/a.w960.webp 960w, /uploads/products/a.webp 1200w');
  });

  it('uses the stem without the .ll marker when the lossless file is served', () => {
    expect(describedVariants('/images/banner.ll.webp?iw=1584&ih=672&v=960,480').srcSet)
      .toBe('/images/banner.w480.webp 480w, /images/banner.w960.webp 960w, /images/banner.ll.webp 1584w');
  });

  it('gives dimensions without srcset when no derivative is smaller', () => {
    expect(describedVariants('/images/cat.jpg?iw=600&ih=512')).toEqual({ width: 600, height: 512 });
  });

  it('ignores malformed values and widths that are not smaller than the image', () => {
    expect(describedVariants('/images/a.jpg?iw=abc&ih=10&v=480')).toEqual({});
    expect(describedVariants('/images/a.jpg?iw=400&ih=300&v=480,960')).toEqual({ width: 400, height: 300 });
    expect(describedVariants('/images/a.svg?iw=400&ih=300&v=200')).toEqual({ width: 400, height: 300 });
  });
});

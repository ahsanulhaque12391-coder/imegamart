import { describe, expect, it } from 'vitest';
import { describedVariants } from '@/components/ui/optimized-image';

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

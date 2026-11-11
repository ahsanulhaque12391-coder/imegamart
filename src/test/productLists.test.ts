import { describe, it, expect } from 'vitest';
import { toggleListed, pushRecent, readList, LIST_LIMIT } from '@/lib/productLists';

describe('productLists', () => {
  it('toggles a product in and out and survives in localStorage', () => {
    expect(toggleListed('wishlist', 'a')).toBe('added');
    expect(readList('wishlist')).toEqual(['a']);
    expect(JSON.parse(localStorage.getItem('imegamart_wishlist')!)).toEqual(['a']);
    expect(toggleListed('wishlist', 'a')).toBe('removed');
    expect(readList('wishlist')).toEqual([]);
  });

  it('refuses a fifth product to compare and changes nothing', () => {
    for (let i = 0; i < LIST_LIMIT.compare; i++) expect(toggleListed('compare', `c${i}`)).toBe('added');
    expect(toggleListed('compare', 'extra')).toBe('full');
    expect(readList('compare')).toHaveLength(LIST_LIMIT.compare);
    expect(toggleListed('compare', 'c0')).toBe('removed');
  });

  it('keeps recently viewed newest first, unique and capped', () => {
    for (let i = 0; i < LIST_LIMIT.recent + 3; i++) pushRecent(`r${i}`);
    pushRecent('r5');
    const ids = readList('recent');
    expect(ids[0]).toBe('r5');
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(LIST_LIMIT.recent);
  });
});

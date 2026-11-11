import { describe, it, expect } from 'vitest';
import { categoryTree, familySlugs } from '@/lib/categoryTree';
import type { Category } from '@/types';

const cat = (id: string, slug: string, extra: Partial<Category> = {}): Category =>
  ({ id, name: slug, slug, icon: '', productCount: 0, isActive: true, sortOrder: Number(id), ...extra });

const cats = [
  cat('1', 'toys'),
  cat('2', 'baby'),
  cat('3', 'cars', { parentId: '1' }),
  cat('4', 'dolls', { parentId: '1' }),
  cat('5', 'hidden', { isActive: false }),
  cat('6', 'orphan', { parentId: '5' }),
];
const products = ['toys', 'cars', 'cars', 'orphan'].map((categorySlug) => ({ categorySlug }));

describe('categoryTree', () => {
  it('nests subcategories and adds their products to the parent count', () => {
    const tree = categoryTree(cats, products);
    expect(tree.map((c) => [c.slug, c.count])).toEqual([['toys', 3], ['orphan', 1]]);
    expect(tree[0].children.map((c) => [c.slug, c.count])).toEqual([['cars', 2]]);
  });

  it('keeps empty categories when no product list is given', () => {
    const tree = categoryTree(cats);
    expect(tree.map((c) => c.slug)).toEqual(['toys', 'baby', 'orphan']);
    expect(tree[0].children.map((c) => c.slug)).toEqual(['cars', 'dolls']);
  });

  it('familySlugs covers a parent and its children, or just the slug itself', () => {
    expect(familySlugs(cats, 'toys')).toEqual(['toys', 'cars', 'dolls']);
    expect(familySlugs(cats, 'cars')).toEqual(['cars']);
    expect(familySlugs(cats, 'unknown')).toEqual(['unknown']);
  });
});

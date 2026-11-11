import type { Category } from '@/types';

export type CountedCategory = Category & { count: number };
export type CategoryNode = CountedCategory & { children: CountedCategory[] };

/** The slugs a category page lists: the category itself plus its subcategories. */
export function familySlugs(categories: Category[], slug: string): string[] {
  const self = categories.find((c) => c.slug === slug);
  return self ? [slug, ...categories.filter((c) => c.parentId === self.id).map((c) => c.slug)] : [slug];
}

/**
 * Active top-level categories in sort order, each with its active
 * subcategories (one level deep). A parent's count includes its children.
 * With a product list, categories without products are left out. A
 * subcategory whose parent is missing or inactive is shown at the top level,
 * so its products never become unreachable.
 */
export function categoryTree(categories: Category[], products?: { categorySlug: string }[]): CategoryNode[] {
  const counts = new Map<string, number>();
  products?.forEach((p) => counts.set(p.categorySlug, (counts.get(p.categorySlug) ?? 0) + 1));
  const active = categories.filter((c) => c.isActive).sort((a, b) => a.sortOrder - b.sortOrder);
  const ids = new Set(active.map((c) => c.id));
  const counted = (c: Category): CountedCategory => ({ ...c, count: counts.get(c.slug) ?? 0 });
  return active
    .filter((c) => !c.parentId || !ids.has(c.parentId))
    .map((c) => {
      const children = active.filter((k) => k.parentId === c.id).map(counted).filter((k) => !products || k.count > 0);
      return { ...counted(c), count: (counts.get(c.slug) ?? 0) + children.reduce((n, k) => n + k.count, 0), children };
    })
    .filter((c) => !products || c.count > 0);
}

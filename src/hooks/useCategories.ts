import { queryOptions, useQuery } from '@tanstack/react-query';
import { getCategories } from '@/services/api';
import type { Category } from '@/types';

export const categoriesQuery = queryOptions<Category[]>({ queryKey: ['categories'], queryFn: getCategories, staleTime: 5 * 60_000 });

export function useCategories() {
  return useQuery(categoriesQuery);
}

import { useQuery } from '@tanstack/react-query'
import { api, toQuery } from './api'
import type { Category, Paginated, Product, Supplier } from './types'

export const keys = {
  products: ['products'] as const,
  product: (id: number | string) => ['products', 'detail', String(id)] as const,
  orders: ['orders'] as const,
  order: (id: number | string) => ['orders', 'detail', String(id)] as const,
  suppliers: ['suppliers'] as const,
  purchaseOrders: ['purchase-orders'] as const,
  categories: ['categories'] as const,
  analytics: ['analytics'] as const,
  movements: ['movements'] as const,
  audit: ['audit'] as const,
  members: ['members'] as const,
}

export function useCategories() {
  return useQuery({ queryKey: keys.categories, queryFn: () => api<Category[]>('/categories') })
}

export function useActiveSuppliers() {
  return useQuery({
    queryKey: [...keys.suppliers, 'active-all'],
    queryFn: () => api<Paginated<Supplier>>('/suppliers?is_active=true&page_size=200'),
    select: (d) => d.results,
  })
}

export function useProductSearch(search: string, enabled = true) {
  return useQuery({
    queryKey: [...keys.products, 'picker', search],
    queryFn: () => api<Paginated<Product>>(`/products${toQuery({ search, page_size: 8, ordering: 'name' })}`),
    enabled,
    placeholderData: (prev) => prev,
  })
}

/** Stock and money change together across these screens; refresh them as one. */
export const STOCK_KEYS = [keys.products, keys.orders, keys.purchaseOrders, keys.analytics, keys.movements, keys.suppliers]

export function invalidateStock(qc: { invalidateQueries: (f: { queryKey: readonly unknown[] }) => unknown }) {
  for (const key of STOCK_KEYS) void qc.invalidateQueries({ queryKey: key })
}

export const DEMO_ACCOUNTS = {
  owner: 'owner@demo.stocksync.dev',
  manager: 'manager@demo.stocksync.dev',
  staff: 'staff@demo.stocksync.dev',
  password: 'stocksync-demo',
}

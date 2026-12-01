import { useQuery } from '@tanstack/react-query'
import { Boxes, Download, Plus, Upload } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useToast } from '../../components/overlay'
import { DataTable, Pagination, SearchInput, Segmented, Toolbar, useListParams, type Column } from '../../components/table'
import { Button, EmptyState, LinkButton, PageHeader, Select, StockBadge } from '../../components/ui'
import { api, download, toQuery } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { count, money } from '../../lib/format'
import { keys, useCategories } from '../../lib/queries'
import type { Paginated, Product } from '../../lib/types'
import { ImportDialog } from './ImportDialog'

const PAGE_SIZE = 25

export default function ProductList() {
  const auth = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const { get, set, page } = useListParams({ ordering: 'name' })
  const [importing, setImporting] = useState(false)
  const [exporting, setExporting] = useState(false)
  const categories = useCategories()

  const filters = {
    search: get('search'),
    category: get('category'),
    stock_status: get('stock_status'),
    archived: get('archived') === 'true' ? 'true' : undefined,
    ordering: get('ordering'),
  }
  const query = useQuery({
    queryKey: [...keys.products, 'list', filters, page],
    queryFn: () => api<Paginated<Product>>(`/products${toQuery({ ...filters, page, page_size: PAGE_SIZE })}`),
    placeholderData: (p) => p,
  })

  const exportCsv = async () => {
    setExporting(true)
    try {
      const { search, category, stock_status, archived } = filters
      await download(`/products/export${toQuery({ search, category, stock_status, archived })}`, 'products.csv')
    } catch {
      toast.error('Export failed. Try again.')
    } finally {
      setExporting(false)
    }
  }

  const columns: Column<Product>[] = [
    {
      key: 'name',
      header: 'Product',
      sort: 'name',
      cell: (p) => (
        <span className="flex flex-col">
          <span className="max-w-[320px] truncate">{p.name}</span>
          <span className="text-xs font-normal text-ink-3">{p.sku}</span>
        </span>
      ),
    },
    { key: 'category', header: 'Category', cell: (p) => <span className="text-ink-2">{p.category_name ?? '—'}</span> },
    { key: 'price', header: 'Price', align: 'right', sort: 'unit_price', cell: (p) => money(p.unit_price) },
    { key: 'on_hand', header: 'On hand', align: 'right', sort: 'on_hand', cell: (p) => count(p.on_hand) },
    { key: 'reserved', header: 'Reserved', align: 'right', cell: (p) => <span className="text-ink-2">{count(p.reserved)}</span> },
    {
      key: 'available',
      header: 'Available',
      align: 'right',
      sort: 'available_qty',
      mobile: true,
      cell: (p) => <span className="font-medium">{count(p.available)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      mobile: true,
      cell: (p) => (p.is_archived ? <span className="text-sm text-ink-3">Archived</span> : <StockBadge status={p.stock_status} />),
    },
  ]

  const filtered = !!(filters.search || filters.category || filters.stock_status)

  return (
    <>
      <PageHeader
        title="Products"
        description={query.data ? `${count(query.data.count)} ${filters.archived ? 'archived' : 'active'} products` : 'Your catalog and stock levels'}
        actions={
          <>
            <Button icon={<Download className="size-4" />} onClick={exportCsv} loading={exporting}>
              Export
            </Button>
            {auth.can('manager') && (
              <>
                <Button icon={<Upload className="size-4" />} onClick={() => setImporting(true)}>
                  Import
                </Button>
                <LinkButton to="/app/products/new" variant="primary" icon={<Plus className="size-4" />}>
                  Add product
                </LinkButton>
              </>
            )}
          </>
        }
      />
      <div className="rounded-lg border border-line bg-surface shadow-panel">
        <Toolbar>
          <SearchInput
            label="Search products"
            placeholder="Search name, SKU or barcode"
            value={filters.search}
            onChange={(v) => set({ search: v })}
          />
          <Select
            aria-label="Category"
            className="sm:w-44"
            value={filters.category}
            onChange={(e) => set({ category: e.target.value })}
          >
            <option value="">All categories</option>
            {categories.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <Segmented
            label="Stock status"
            value={filters.stock_status || 'all'}
            onChange={(v) => set({ stock_status: v === 'all' ? null : v })}
            options={[
              { value: 'all', label: 'All' },
              { value: 'in_stock', label: 'In stock' },
              { value: 'low_stock', label: 'Low' },
              { value: 'out_of_stock', label: 'Out' },
            ]}
          />
          <label className="flex items-center gap-2 text-sm text-ink-2 sm:ml-auto">
            <input
              type="checkbox"
              className="size-4 accent-accent"
              checked={!!filters.archived}
              onChange={(e) => set({ archived: e.target.checked ? 'true' : null })}
            />
            Show archived
          </label>
        </Toolbar>
        <DataTable
          caption="Products"
          columns={columns}
          rows={query.data?.results}
          rowKey={(p) => p.id}
          loading={query.isFetching}
          error={query.error}
          onRetry={() => void query.refetch()}
          rowHref={(p) => `/app/products/${p.id}`}
          onRowClick={(p) => navigate(`/app/products/${p.id}`)}
          ordering={filters.ordering}
          onOrderingChange={(o) => set({ ordering: o })}
          empty={
            filtered ? (
              <EmptyState
                title="No products match these filters"
                action={
                  <Button size="sm" onClick={() => set({ search: null, category: null, stock_status: null })}>
                    Clear filters
                  </Button>
                }
              />
            ) : (
              <EmptyState
                icon={<Boxes className="size-6" />}
                title={filters.archived ? 'No archived products' : 'No products yet'}
                description="Add products one at a time or import your catalog from a CSV file."
                action={
                  auth.can('manager') && !filters.archived ? (
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => setImporting(true)}>
                        Import CSV
                      </Button>
                      <LinkButton size="sm" variant="primary" to="/app/products/new">
                        Add product
                      </LinkButton>
                    </div>
                  ) : undefined
                }
              />
            )
          }
        />
        {query.data && (
          <Pagination
            page={query.data.page}
            totalPages={query.data.total_pages}
            count={query.data.count}
            pageSize={PAGE_SIZE}
            onPage={(p) => set({ page: p }, false)}
          />
        )}
      </div>
      <ImportDialog open={importing} onClose={() => setImporting(false)} />
    </>
  )
}

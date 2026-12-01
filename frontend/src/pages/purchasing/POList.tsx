import { useQuery } from '@tanstack/react-query'
import { ClipboardList, Plus } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { DataTable, Pagination, SearchInput, Segmented, Toolbar, useListParams, type Column } from '../../components/table'
import { EmptyState, LinkButton, PageHeader, POStatusBadge } from '../../components/ui'
import { api, toQuery } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { count, date, money } from '../../lib/format'
import { keys } from '../../lib/queries'
import type { Paginated, POListItem } from '../../lib/types'

const PAGE_SIZE = 25

export default function POList() {
  const auth = useAuth()
  const navigate = useNavigate()
  const { get, set, page } = useListParams({ ordering: '-created_at' })
  const filters = { search: get('search'), status: get('status'), ordering: get('ordering') }
  const query = useQuery({
    queryKey: [...keys.purchaseOrders, 'list', filters, page],
    queryFn: () => api<Paginated<POListItem>>(`/purchase-orders${toQuery({ ...filters, page, page_size: PAGE_SIZE })}`),
    placeholderData: (p) => p,
  })

  const columns: Column<POListItem>[] = [
    { key: 'ref', header: 'Purchase order', sort: 'number', cell: (p) => p.reference },
    { key: 'supplier', header: 'Supplier', mobile: true, cell: (p) => p.supplier_name },
    { key: 'status', header: 'Status', mobile: true, cell: (p) => <POStatusBadge status={p.status} /> },
    {
      key: 'progress',
      header: 'Received',
      align: 'right',
      cell: (p) => {
        const pct = p.units_ordered ? Math.round((p.units_received / p.units_ordered) * 100) : 0
        return (
          <span className="inline-flex items-center justify-end gap-2">
            <span className="h-1.5 w-16 overflow-hidden rounded-full bg-hover" aria-hidden>
              <span className="block h-full bg-accent" style={{ width: `${pct}%` }} />
            </span>
            {count(p.units_received)} / {count(p.units_ordered)}
          </span>
        )
      },
    },
    { key: 'total', header: 'Total cost', align: 'right', sort: 'total_cost', cell: (p) => money(p.total_cost) },
    { key: 'expected', header: 'Expected', sort: 'expected_date', cell: (p) => <span className="text-ink-2">{date(p.expected_date)}</span> },
  ]

  return (
    <>
      <PageHeader
        title="Purchase orders"
        description="Stock ordered from suppliers and what has arrived"
        actions={auth.can('manager') && <LinkButton to="/app/purchase-orders/new" variant="primary" icon={<Plus className="size-4" />}>New purchase order</LinkButton>}
      />
      <div className="rounded-lg border border-line bg-surface shadow-panel">
        <Toolbar>
          <SearchInput label="Search purchase orders" placeholder="Supplier or PO number" value={filters.search} onChange={(v) => set({ search: v })} />
          <Segmented
            label="Status"
            value={filters.status || 'all'}
            onChange={(v) => set({ status: v === 'all' ? null : v })}
            options={[
              { value: 'all', label: 'All' },
              { value: 'draft', label: 'Draft' },
              { value: 'ordered', label: 'Ordered' },
              { value: 'partially_received', label: 'Partial' },
              { value: 'received', label: 'Received' },
              { value: 'cancelled', label: 'Cancelled' },
            ]}
          />
        </Toolbar>
        <DataTable
          caption="Purchase orders"
          columns={columns}
          rows={query.data?.results}
          rowKey={(p) => p.id}
          loading={query.isFetching}
          error={query.error}
          onRetry={() => void query.refetch()}
          rowHref={(p) => `/app/purchase-orders/${p.id}`}
          onRowClick={(p) => navigate(`/app/purchase-orders/${p.id}`)}
          ordering={filters.ordering}
          onOrderingChange={(o) => set({ ordering: o })}
          empty={
            <EmptyState
              icon={<ClipboardList className="size-6" />}
              title={filters.search || filters.status ? 'No purchase orders match' : 'No purchase orders yet'}
              description="Order stock from a supplier, then receive it here when it arrives."
              action={auth.can('manager') && !filters.status ? <LinkButton to="/app/purchase-orders/new" size="sm" variant="primary">New purchase order</LinkButton> : undefined}
            />
          }
        />
        {query.data && <Pagination page={query.data.page} totalPages={query.data.total_pages} count={query.data.count} pageSize={PAGE_SIZE} onPage={(p) => set({ page: p }, false)} />}
      </div>
    </>
  )
}

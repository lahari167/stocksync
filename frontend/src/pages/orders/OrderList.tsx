import { useQuery } from '@tanstack/react-query'
import { Plus, ShoppingCart } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { DataTable, Pagination, SearchInput, Segmented, Toolbar, useListParams, type Column } from '../../components/table'
import { Button, EmptyState, Input, LinkButton, OrderStatusBadge, PageHeader } from '../../components/ui'
import { api, toQuery } from '../../lib/api'
import { count, dateTime, money } from '../../lib/format'
import { keys } from '../../lib/queries'
import type { OrderListItem, Paginated } from '../../lib/types'

const PAGE_SIZE = 25

export default function OrderList() {
  const navigate = useNavigate()
  const { get, set, page } = useListParams({ ordering: '-created_at' })
  const filters = {
    search: get('search'),
    status: get('status'),
    date_from: get('date_from'),
    date_to: get('date_to'),
    ordering: get('ordering'),
  }
  const query = useQuery({
    queryKey: [...keys.orders, 'list', filters, page],
    queryFn: () => api<Paginated<OrderListItem>>(`/orders${toQuery({ ...filters, page, page_size: PAGE_SIZE })}`),
    placeholderData: (p) => p,
  })

  const columns: Column<OrderListItem>[] = [
    { key: 'ref', header: 'Order', sort: 'number', cell: (o) => `${o.reference}` },
    {
      key: 'customer',
      header: 'Customer',
      sort: 'customer_name',
      mobile: true,
      cell: (o) => (
        <span className="flex flex-col">
          <span className="text-ink">{o.customer_name}</span>
          {o.customer_email && <span className="text-xs text-ink-3 max-md:hidden">{o.customer_email}</span>}
        </span>
      ),
    },
    { key: 'status', header: 'Status', mobile: true, cell: (o) => <OrderStatusBadge status={o.status} /> },
    { key: 'items', header: 'Units', align: 'right', cell: (o) => count(o.unit_count) },
    { key: 'total', header: 'Total', align: 'right', sort: 'total', mobile: true, cell: (o) => <span className="font-medium">{money(o.total)}</span> },
    { key: 'created', header: 'Placed', sort: 'created_at', cell: (o) => <span className="num text-ink-2">{dateTime(o.created_at)}</span> },
  ]
  const filtered = !!(filters.search || filters.status || filters.date_from || filters.date_to)

  return (
    <>
      <PageHeader
        title="Orders"
        description={query.data ? `${count(query.data.count)} orders` : 'Customer orders and fulfilment'}
        actions={
          <LinkButton to="/app/orders/new" variant="primary" icon={<Plus className="size-4" />}>
            New order
          </LinkButton>
        }
      />
      <div className="rounded-lg border border-line bg-surface shadow-panel">
        <Toolbar>
          <SearchInput label="Search orders" placeholder="Customer or order number" value={filters.search} onChange={(v) => set({ search: v })} />
          <Segmented
            label="Status"
            value={filters.status || 'all'}
            onChange={(v) => set({ status: v === 'all' ? null : v })}
            options={[
              { value: 'all', label: 'All' },
              { value: 'pending', label: 'Pending' },
              { value: 'confirmed', label: 'Confirmed' },
              { value: 'fulfilled', label: 'Fulfilled' },
              { value: 'cancelled', label: 'Cancelled' },
            ]}
          />
          <div className="flex items-center gap-2 sm:ml-auto">
            <Input type="date" aria-label="From date" className="w-auto! max-sm:min-w-0 max-sm:flex-1" value={filters.date_from} onChange={(e) => set({ date_from: e.target.value })} />
            <span className="text-sm text-ink-3">to</span>
            <Input type="date" aria-label="To date" className="w-auto! max-sm:min-w-0 max-sm:flex-1" value={filters.date_to} onChange={(e) => set({ date_to: e.target.value })} />
          </div>
        </Toolbar>
        <DataTable
          caption="Orders"
          columns={columns}
          rows={query.data?.results}
          rowKey={(o) => o.id}
          loading={query.isFetching}
          error={query.error}
          onRetry={() => void query.refetch()}
          rowHref={(o) => `/app/orders/${o.id}`}
          onRowClick={(o) => navigate(`/app/orders/${o.id}`)}
          ordering={filters.ordering}
          onOrderingChange={(o) => set({ ordering: o })}
          empty={
            filtered ? (
              <EmptyState
                title="No orders match these filters"
                action={<Button size="sm" onClick={() => set({ search: null, status: null, date_from: null, date_to: null })}>Clear filters</Button>}
              />
            ) : (
              <EmptyState
                icon={<ShoppingCart className="size-6" />}
                title="No orders yet"
                description="Orders reserve stock as soon as they’re created."
                action={<LinkButton to="/app/orders/new" size="sm" variant="primary">Create the first order</LinkButton>}
              />
            )
          }
        />
        {query.data && (
          <Pagination page={query.data.page} totalPages={query.data.total_pages} count={query.data.count} pageSize={PAGE_SIZE} onPage={(p) => set({ page: p }, false)} />
        )}
      </div>
    </>
  )
}

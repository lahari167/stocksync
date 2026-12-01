import { useQuery } from '@tanstack/react-query'
import { Plus, Truck } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { DataTable, Pagination, SearchInput, Segmented, Toolbar, useListParams, type Column } from '../../components/table'
import { Badge, EmptyState, LinkButton, PageHeader } from '../../components/ui'
import { api, toQuery } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { count, money } from '../../lib/format'
import { keys } from '../../lib/queries'
import type { Paginated, Supplier } from '../../lib/types'

const PAGE_SIZE = 25

export default function SupplierList() {
  const auth = useAuth()
  const navigate = useNavigate()
  const { get, set, page } = useListParams({ is_active: 'true', ordering: 'name' })
  const filters = { search: get('search'), is_active: get('is_active') === 'all' ? '' : get('is_active'), ordering: get('ordering') }
  const query = useQuery({
    queryKey: [...keys.suppliers, 'list', filters, page],
    queryFn: () => api<Paginated<Supplier>>(`/suppliers${toQuery({ ...filters, page, page_size: PAGE_SIZE })}`),
    placeholderData: (p) => p,
  })

  const columns: Column<Supplier>[] = [
    {
      key: 'name',
      header: 'Supplier',
      sort: 'name',
      cell: (s) => (
        <span className="inline-flex items-center gap-2">
          {s.name}
          {!s.is_active && <Badge dot={false}>Inactive</Badge>}
        </span>
      ),
    },
    {
      key: 'contact',
      header: 'Contact',
      mobile: true,
      cell: (s) => (
        <span className="flex flex-col text-ink-2">
          <span>{s.contact_name || '—'}</span>
          {s.email && <span className="text-xs text-ink-3 max-md:hidden">{s.email}</span>}
        </span>
      ),
    },
    { key: 'lead', header: 'Lead time', align: 'right', sort: 'lead_time_days', cell: (s) => `${s.lead_time_days} days` },
    { key: 'products', header: 'Products', align: 'right', cell: (s) => count(s.product_count) },
    { key: 'open', header: 'Open POs', align: 'right', mobile: true, cell: (s) => count(s.open_po_count) },
    { key: 'spent', header: 'Purchased', align: 'right', cell: (s) => money(s.total_purchased) },
  ]

  return (
    <>
      <PageHeader
        title="Suppliers"
        description="Who you buy from, their lead times and purchase history"
        actions={
          auth.can('manager') && (
            <LinkButton to="/app/suppliers/new" variant="primary" icon={<Plus className="size-4" />}>
              Add supplier
            </LinkButton>
          )
        }
      />
      <div className="rounded-lg border border-line bg-surface shadow-panel">
        <Toolbar>
          <SearchInput label="Search suppliers" placeholder="Name, contact or email" value={filters.search} onChange={(v) => set({ search: v })} />
          <Segmented
            label="Status"
            value={get('is_active')}
            onChange={(v) => set({ is_active: v })}
            options={[
              { value: 'true', label: 'Active' },
              { value: 'false', label: 'Inactive' },
              { value: 'all', label: 'All' },
            ]}
          />
        </Toolbar>
        <DataTable
          caption="Suppliers"
          columns={columns}
          rows={query.data?.results}
          rowKey={(s) => s.id}
          loading={query.isFetching}
          error={query.error}
          onRetry={() => void query.refetch()}
          rowHref={(s) => `/app/suppliers/${s.id}`}
          onRowClick={(s) => navigate(`/app/suppliers/${s.id}`)}
          ordering={filters.ordering}
          onOrderingChange={(o) => set({ ordering: o })}
          empty={
            <EmptyState
              icon={<Truck className="size-6" />}
              title={filters.search ? 'No suppliers match your search' : 'No suppliers here'}
              description="Suppliers are linked to products and used for purchase orders."
              action={auth.can('manager') && !filters.search ? <LinkButton to="/app/suppliers/new" size="sm" variant="primary">Add supplier</LinkButton> : undefined}
            />
          }
        />
        {query.data && (
          <Pagination page={query.data.page} totalPages={query.data.total_pages} count={query.data.count} pageSize={PAGE_SIZE} onPage={(p) => set({ page: p }, false)} />
        )}
      </div>
    </>
  )
}

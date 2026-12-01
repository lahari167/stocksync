import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Dialog } from '../components/overlay'
import { DataTable, Pagination, SearchInput, Toolbar, useListParams, type Column } from '../components/table'
import { EmptyState, Input, PageHeader, Select } from '../components/ui'
import { api, toQuery } from '../lib/api'
import { dateTime } from '../lib/format'
import { keys } from '../lib/queries'
import type { AuditLog as Entry, Paginated } from '../lib/types'

const PAGE_SIZE = 30

export default function AuditLog() {
  const { get, set, page } = useListParams()
  const [selected, setSelected] = useState<Entry | null>(null)
  const filters = { search: get('search'), action: get('action'), date_from: get('date_from'), date_to: get('date_to') }
  const query = useQuery({
    queryKey: [...keys.audit, filters, page],
    queryFn: () => api<Paginated<Entry>>(`/audit-logs${toQuery({ ...filters, page, page_size: PAGE_SIZE })}`),
    placeholderData: (p) => p,
    staleTime: 0,
  })

  const columns: Column<Entry>[] = [
    { key: 'summary', header: 'Event', cell: (e) => <span className="whitespace-normal">{e.summary}</span> },
    { key: 'actor', header: 'By', mobile: true, cell: (e) => <span className="text-ink-2">{e.actor_name ?? (e.actor_email || 'System')}</span> },
    { key: 'action', header: 'Action', cell: (e) => <code className="text-xs text-ink-2">{e.action}</code> },
    { key: 'when', header: 'When', mobile: true, cell: (e) => <span className="num text-ink-2">{dateTime(e.created_at)}</span> },
  ]

  return (
    <>
      <PageHeader title="Audit log" description="Sensitive actions, recorded once and never edited." />
      <div className="rounded-lg border border-line bg-surface shadow-panel">
        <Toolbar>
          <SearchInput label="Search audit log" placeholder="Search events or email" value={filters.search} onChange={(v) => set({ search: v })} />
          <Select aria-label="Area" className="sm:w-48" value={filters.action} onChange={(e) => set({ action: e.target.value })}>
            <option value="">All areas</option>
            <option value="stock.">Stock adjustments</option>
            <option value="product.">Products</option>
            <option value="order.">Orders</option>
            <option value="purchase_order.">Purchasing</option>
            <option value="user.">Users</option>
            <option value="organization.">Organization</option>
          </Select>
          <div className="flex items-center gap-2 sm:ml-auto">
            <Input type="date" aria-label="From date" className="w-auto! max-sm:min-w-0 max-sm:flex-1" value={filters.date_from} onChange={(e) => set({ date_from: e.target.value })} />
            <span className="text-sm text-ink-3">to</span>
            <Input type="date" aria-label="To date" className="w-auto! max-sm:min-w-0 max-sm:flex-1" value={filters.date_to} onChange={(e) => set({ date_to: e.target.value })} />
          </div>
        </Toolbar>
        <DataTable
          caption="Audit log"
          columns={columns}
          rows={query.data?.results}
          rowKey={(e) => e.id}
          loading={query.isFetching}
          error={query.error}
          onRetry={() => void query.refetch()}
          onRowClick={setSelected}
          empty={<EmptyState title="No events match" description="Adjustments, cancellations, receipts and team changes appear here." />}
        />
        {query.data && <Pagination page={query.data.page} totalPages={query.data.total_pages} count={query.data.count} pageSize={PAGE_SIZE} onPage={(p) => set({ page: p }, false)} />}
      </div>
      <Dialog open={!!selected} onClose={() => setSelected(null)} title="Event details" description={selected?.summary} size="lg">
        {selected && (
          <dl className="grid grid-cols-[120px_1fr] gap-y-2 text-sm">
            <dt className="text-ink-2">When</dt>
            <dd className="num">{dateTime(selected.created_at)}</dd>
            <dt className="text-ink-2">By</dt>
            <dd>{selected.actor_name ?? 'System'} {selected.actor_email && <span className="text-ink-3">({selected.actor_email})</span>}</dd>
            <dt className="text-ink-2">Action</dt>
            <dd><code>{selected.action}</code></dd>
            <dt className="text-ink-2">Record</dt>
            <dd>{selected.entity_type} {selected.entity_id}</dd>
            <dt className="text-ink-2">IP address</dt>
            <dd>{selected.ip_address ?? '—'}</dd>
            {Object.keys(selected.metadata).length > 0 && (
              <>
                <dt className="text-ink-2">Data</dt>
                <dd>
                  <pre className="overflow-x-auto rounded-md border border-line bg-canvas p-3 text-xs">{JSON.stringify(selected.metadata, null, 2)}</pre>
                </dd>
              </>
            )}
          </dl>
        )}
      </Dialog>
    </>
  )
}

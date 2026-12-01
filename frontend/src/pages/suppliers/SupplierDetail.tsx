import { useQuery } from '@tanstack/react-query'
import { Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { DataTable, Pagination, type Column } from '../../components/table'
import { Badge, EmptyState, ErrorState, Facts, LinkButton, PageHeader, Panel, POStatusBadge, Spinner, StockBadge } from '../../components/ui'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { count, date, money } from '../../lib/format'
import { keys } from '../../lib/queries'
import type { Paginated, POListItem, Product, Supplier } from '../../lib/types'
import { BackLink } from '../products/ProductDetail'

export default function SupplierDetail() {
  const { id = '' } = useParams()
  const auth = useAuth()
  const navigate = useNavigate()
  const [page, setPage] = useState(1)
  const supplier = useQuery({ queryKey: [...keys.suppliers, 'detail', id], queryFn: () => api<Supplier>(`/suppliers/${id}`) })
  const products = useQuery({
    queryKey: [...keys.products, 'supplier', id],
    queryFn: () => api<Paginated<Product>>(`/products?supplier=${id}&page_size=100`),
  })
  const pos = useQuery({
    queryKey: [...keys.purchaseOrders, 'supplier', id, page],
    queryFn: () => api<Paginated<POListItem>>(`/purchase-orders?supplier=${id}&page=${page}&page_size=10`),
    placeholderData: (p) => p,
  })

  if (supplier.isError) return <ErrorState error={supplier.error} onRetry={() => void supplier.refetch()} />
  if (!supplier.data) return <Spinner />
  const s = supplier.data

  const poColumns: Column<POListItem>[] = [
    { key: 'ref', header: 'Purchase order', cell: (p) => p.reference },
    { key: 'status', header: 'Status', mobile: true, cell: (p) => <POStatusBadge status={p.status} /> },
    { key: 'units', header: 'Received', align: 'right', mobile: true, cell: (p) => `${count(p.units_received)} / ${count(p.units_ordered)}` },
    { key: 'total', header: 'Total', align: 'right', cell: (p) => money(p.total_cost) },
    { key: 'date', header: 'Created', cell: (p) => <span className="text-ink-2">{date(p.created_at)}</span> },
  ]

  return (
    <>
      <PageHeader
        back={<BackLink to="/app/suppliers" label="Suppliers" />}
        title={
          <span className="flex items-center gap-2.5">
            {s.name}
            {!s.is_active && <Badge dot={false}>Inactive</Badge>}
          </span>
        }
        description={`${s.lead_time_days}-day lead time · ${count(s.product_count)} products`}
        actions={
          auth.can('manager') && (
            <>
              <LinkButton to={`/app/suppliers/${s.id}/edit`} icon={<Pencil className="size-4" />}>Edit</LinkButton>
              {s.is_active && (
                <LinkButton to={`/app/purchase-orders/new?supplier=${s.id}`} variant="primary" icon={<Plus className="size-4" />}>
                  New purchase order
                </LinkButton>
              )}
            </>
          )
        }
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          <Panel title="Purchase history">
            <DataTable
              caption="Purchase orders"
              columns={poColumns}
              rows={pos.data?.results}
              rowKey={(p) => p.id}
              loading={pos.isFetching}
              error={pos.error}
              onRetry={() => void pos.refetch()}
              rowHref={(p) => `/app/purchase-orders/${p.id}`}
              onRowClick={(p) => navigate(`/app/purchase-orders/${p.id}`)}
              empty={<EmptyState title="No purchase orders yet" />}
            />
            {pos.data && <Pagination page={pos.data.page} totalPages={pos.data.total_pages} count={pos.data.count} pageSize={10} onPage={setPage} />}
          </Panel>
          <Panel title="Products supplied">
            {products.isError ? (
              <ErrorState error={products.error} onRetry={() => void products.refetch()} />
            ) : !products.data ? (
              <Spinner />
            ) : products.data.results.length === 0 ? (
              <EmptyState title="No products linked" description="Link suppliers on a product’s edit page, or by ordering from them." />
            ) : (
              <ul className="divide-y divide-line">
                {products.data.results.map((p) => {
                  const link = p.suppliers.find((x) => x.supplier_id === s.id)
                  return (
                    <li key={p.id}>
                      <Link to={`/app/products/${p.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-canvas">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{p.name}</span>
                          <span className="text-xs text-ink-3">{p.sku}</span>
                        </span>
                        <span className="num text-sm text-ink-2">{money(link?.unit_cost ?? p.unit_cost)}</span>
                        <span className="num w-20 text-right text-sm">{count(p.available)} avail.</span>
                        <StockBadge status={p.stock_status} />
                      </Link>
                    </li>
                  )
                })}
              </ul>
            )}
          </Panel>
        </div>
        <aside className="space-y-5">
          <Panel title="Contact">
            <Facts
              items={[
                ['Contact', s.contact_name || '—'],
                ['Email', s.email ? <a className="text-accent hover:underline" href={`mailto:${s.email}`}>{s.email}</a> : '—'],
                ['Phone', s.phone || '—'],
                ['Website', s.website ? <a className="text-accent hover:underline" href={s.website} target="_blank" rel="noreferrer">Visit</a> : '—'],
              ]}
            />
            {s.address && <p className="border-t border-line px-4 py-3 text-sm whitespace-pre-line text-ink-2">{s.address}</p>}
          </Panel>
          <Panel title="Totals">
            <Facts items={[['Purchased to date', money(s.total_purchased)], ['Open purchase orders', count(s.open_po_count)], ['Supplier since', date(s.created_at)]]} />
          </Panel>
          {s.notes && (
            <Panel title="Notes">
              <p className="px-4 py-3 text-sm whitespace-pre-line text-ink-2">{s.notes}</p>
            </Panel>
          )}
        </aside>
      </div>
    </>
  )
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Archive, ArchiveRestore, ChevronLeft, Pencil, SlidersHorizontal } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Dialog, useToast } from '../../components/overlay'
import { DataTable, Pagination, type Column } from '../../components/table'
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Facts,
  LinkButton,
  PageHeader,
  Panel,
  Spinner,
  StockBadge,
} from '../../components/ui'
import { api, ApiError } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { count, dateTime, money, signed } from '../../lib/format'
import { invalidateStock, keys } from '../../lib/queries'
import type { Movement, Paginated, Product } from '../../lib/types'
import { AdjustDialog } from './AdjustDialog'
import { MOVEMENT_LABEL, REASON_LABEL } from './movementLabels'

const PAGE_SIZE = 20

function refLink(m: Movement) {
  if (!m.reference_label || !m.reference_id) return null
  const to = m.reference_type === 'order' ? `/app/orders/${m.reference_id}` : `/app/purchase-orders/${m.reference_id}`
  return (
    <Link to={to} className="text-accent hover:underline" onClick={(e) => e.stopPropagation()}>
      {m.reference_label}
    </Link>
  )
}

export function BackLink({ to, label }: { to: string; label: string }) {
  return (
    <Link to={to} className="inline-flex items-center gap-1 text-sm text-ink-2 hover:text-ink">
      <ChevronLeft className="size-4" />
      {label}
    </Link>
  )
}

export default function ProductDetail() {
  const { id = '' } = useParams()
  const auth = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const [page, setPage] = useState(1)
  const [adjusting, setAdjusting] = useState(false)
  const [confirmArchive, setConfirmArchive] = useState(false)

  const product = useQuery({ queryKey: keys.product(id), queryFn: () => api<Product>(`/products/${id}`) })
  const history = useQuery({
    queryKey: [...keys.movements, 'product', id, page],
    queryFn: () => api<Paginated<Movement>>(`/products/${id}/movements?page=${page}&page_size=${PAGE_SIZE}`),
    placeholderData: (p) => p,
  })

  const archive = useMutation({
    mutationFn: (archived: boolean) => api<Product>(`/products/${id}/${archived ? 'archive' : 'unarchive'}`, { method: 'POST' }),
    onSuccess: (p) => {
      qc.setQueryData(keys.product(id), p)
      invalidateStock(qc)
      setConfirmArchive(false)
      toast.success(p.is_archived ? 'Product archived' : 'Product restored')
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not update product'),
  })

  if (product.isError) return <ErrorState error={product.error} onRetry={() => void product.refetch()} />
  if (!product.data) return <Spinner />
  const p = product.data
  const margin = Number(p.unit_price) > 0 ? ((Number(p.unit_price) - Number(p.unit_cost)) / Number(p.unit_price)) * 100 : null

  const columns: Column<Movement>[] = [
    {
      key: 'when',
      header: 'Date',
      cell: (m) => (
        <span className="flex flex-col">
          <span className="num text-ink-2">{dateTime(m.created_at)}</span>
          <span className="text-xs font-normal text-ink-3">{m.created_by_name ?? 'System'}</span>
        </span>
      ),
    },
    {
      key: 'type',
      header: 'Movement',
      mobile: true,
      cell: (m) => (
        <span className="flex flex-col">
          <span className="font-medium text-ink">{MOVEMENT_LABEL[m.movement_type]}</span>
          {(m.reason || m.note) && (
            <span className="max-w-[260px] truncate text-xs text-ink-3" title={m.note}>
              {[m.reason && REASON_LABEL[m.reason], m.note].filter(Boolean).join(' · ')}
            </span>
          )}
        </span>
      ),
    },
    { key: 'ref', header: 'Reference', cell: (m) => refLink(m) ?? <span className="text-ink-3">—</span> },
    {
      key: 'on_hand',
      header: 'On hand',
      align: 'right',
      mobile: true,
      cell: (m) =>
        m.on_hand_delta ? (
          <span className={clsx('font-medium', m.on_hand_delta > 0 ? 'text-success' : 'text-ink')}>{signed(m.on_hand_delta)}</span>
        ) : (
          <span className="text-ink-3">—</span>
        ),
    },
    {
      key: 'reserved',
      header: 'Reserved',
      align: 'right',
      mobile: true,
      cell: (m) => (m.reserved_delta ? signed(m.reserved_delta) : <span className="text-ink-3">—</span>),
    },
    { key: 'balance', header: 'Balance', align: 'right', cell: (m) => `${count(m.on_hand_after)} / ${count(m.reserved_after)}` },
  ]

  return (
    <>
      <PageHeader
        back={<BackLink to="/app/products" label="Products" />}
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            {p.name}
            {p.is_archived ? <Badge>Archived</Badge> : <StockBadge status={p.stock_status} />}
          </span>
        }
        description={`${p.sku}${p.category_name ? ` · ${p.category_name}` : ''}`}
        actions={
          auth.can('manager') && (
            <>
              <Button
                icon={p.is_archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
                onClick={() => (p.is_archived ? archive.mutate(false) : setConfirmArchive(true))}
                loading={archive.isPending}
              >
                {p.is_archived ? 'Restore' : 'Archive'}
              </Button>
              <LinkButton to={`/app/products/${p.id}/edit`} icon={<Pencil className="size-4" />}>
                Edit
              </LinkButton>
              {!p.is_archived && (
                <Button variant="primary" icon={<SlidersHorizontal className="size-4" />} onClick={() => setAdjusting(true)}>
                  Adjust stock
                </Button>
              )}
            </>
          )
        }
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          <section
            aria-label="Stock position"
            className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line shadow-panel sm:grid-cols-4"
          >
            {[
              ['On hand', p.on_hand, 'Physically in stock'],
              ['Reserved', p.reserved, 'Held for open orders'],
              ['Available', p.available, `Alert at ${p.low_stock_threshold}`],
              ['Sold', p.sold, 'Shipped, all time'],
            ].map(([label, value, hint]) => (
              <div key={label as string} className="bg-surface px-4 py-3.5">
                <p className="text-sm text-ink-2">{label}</p>
                <p className={clsx('num mt-1 text-xl font-semibold', label === 'Available' && p.available <= 0 && 'text-danger')}>
                  {count(value as number)}
                </p>
                <p className="mt-0.5 text-xs text-ink-3">{hint}</p>
              </div>
            ))}
          </section>

          <Panel title="Stock history" bodyClassName="min-w-0">
            <DataTable
              caption="Stock history"
              columns={columns}
              rows={history.data?.results}
              rowKey={(m) => m.id}
              loading={history.isFetching}
              error={history.error}
              onRetry={() => void history.refetch()}
              empty={<EmptyState title="No stock movements yet" description="Receipts, sales and adjustments will be listed here." />}
            />
            {history.data && (
              <Pagination
                page={history.data.page}
                totalPages={history.data.total_pages}
                count={history.data.count}
                pageSize={PAGE_SIZE}
                onPage={setPage}
              />
            )}
          </Panel>
        </div>

        <aside className="space-y-5">
          <Panel title="Details">
            <Facts
              items={[
                ['Price', money(p.unit_price)],
                ['Unit cost', money(p.unit_cost)],
                ['Margin', margin === null ? '—' : `${margin.toFixed(1)}%`],
                ['Stock value at cost', money(p.stock_value)],
                ['Low-stock threshold', count(p.low_stock_threshold)],
                ['Barcode', p.barcode || '—'],
                ['Updated', dateTime(p.updated_at)],
              ]}
            />
          </Panel>
          <Panel title="Suppliers">
            {p.suppliers.length === 0 ? (
              <p className="px-4 py-3.5 text-sm text-ink-3">No suppliers linked.</p>
            ) : (
              <ul className="divide-y divide-line">
                {p.suppliers.map((s) => (
                  <li key={s.supplier_id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <Link to={`/app/suppliers/${s.supplier_id}`} className="font-medium text-ink hover:text-accent">
                      {s.supplier_name}
                    </Link>
                    <span className="num text-sm text-ink-2">{s.unit_cost ? money(s.unit_cost) : ''}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          {p.description && (
            <Panel title="Description">
              <p className="px-4 py-3.5 text-sm leading-5 whitespace-pre-line text-ink-2">{p.description}</p>
            </Panel>
          )}
        </aside>
      </div>

      <AdjustDialog product={p} open={adjusting} onClose={() => setAdjusting(false)} />
      <Dialog
        open={confirmArchive}
        onClose={() => setConfirmArchive(false)}
        title={`Archive ${p.name}?`}
        description="Archived products are hidden from the catalog and can’t be sold. History is kept and you can restore it any time."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmArchive(false)}>
              Cancel
            </Button>
            <Button variant="danger" loading={archive.isPending} onClick={() => archive.mutate(true)}>
              Archive product
            </Button>
          </>
        }
      />
    </>
  )
}

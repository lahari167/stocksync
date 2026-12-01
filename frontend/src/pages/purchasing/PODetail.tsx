import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { PackagePlus, Send, XCircle } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Dialog, useToast } from '../../components/overlay'
import { Alert, Button, ErrorState, Facts, Field, Input, PageHeader, Panel, POStatusBadge, Spinner } from '../../components/ui'
import { api, ApiError, newIdempotencyKey } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { count, date, dateTime, money } from '../../lib/format'
import { invalidateStock, keys } from '../../lib/queries'
import type { PurchaseOrder } from '../../lib/types'
import { BackLink } from '../products/ProductDetail'

export default function PODetail() {
  const { id = '' } = useParams()
  const auth = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const qKey = [...keys.purchaseOrders, 'detail', id]
  const po = useQuery({ queryKey: qKey, queryFn: () => api<PurchaseOrder>(`/purchase-orders/${id}`) })
  const [receiving, setReceiving] = useState<Record<number, string>>({})
  const [note, setNote] = useState('')
  const [receiveError, setReceiveError] = useState('')
  const [receiveKey, setReceiveKey] = useState(newIdempotencyKey)
  const [cancelOpen, setCancelOpen] = useState(false)

  const done = (p: PurchaseOrder, message: string) => {
    qc.setQueryData(qKey, p)
    invalidateStock(qc)
    toast.success(message)
  }

  const action = useMutation({
    mutationFn: (a: 'mark-ordered' | 'cancel') => api<PurchaseOrder>(`/purchase-orders/${id}/${a}`, { method: 'POST' }),
    onSuccess: (p, a) => {
      setCancelOpen(false)
      done(p, a === 'cancel' ? `${p.reference} cancelled` : `${p.reference} marked as ordered`)
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not update the purchase order'),
  })

  const receive = useMutation({
    mutationFn: () =>
      api<PurchaseOrder>(`/purchase-orders/${id}/receive`, {
        idempotencyKey: receiveKey,
        body: {
          note,
          items: Object.entries(receiving)
            .map(([item_id, q]) => ({ item_id: Number(item_id), quantity: Number.parseInt(q, 10) || 0 }))
            .filter((l) => l.quantity > 0),
        },
      }),
    onSuccess: (p) => {
      const units = Object.values(receiving).reduce((s, q) => s + (Number.parseInt(q, 10) || 0), 0)
      setReceiving({})
      setNote('')
      setReceiveError('')
      setReceiveKey(newIdempotencyKey())
      done(p, `Received ${units} units. Stock updated.`)
    },
    onError: (e) => {
      setReceiveKey(newIdempotencyKey())
      setReceiveError(e instanceof ApiError ? e.message : 'Could not record the receipt')
    },
  })

  if (po.isError) return <ErrorState error={po.error} onRetry={() => void po.refetch()} />
  if (!po.data) return <Spinner />
  const p = po.data
  const canReceive = p.status === 'ordered' || p.status === 'partially_received'
  const totals = p.items.reduce((s, i) => ({ ordered: s.ordered + i.quantity_ordered, received: s.received + i.quantity_received }), { ordered: 0, received: 0 })
  const entered = Object.entries(receiving).map(([itemId, q]) => ({ item: p.items.find((i) => i.id === Number(itemId))!, qty: Number.parseInt(q, 10) || 0 }))
  const overLines = entered.filter((e) => e.item && e.qty > e.item.quantity_outstanding)
  const unitsEntered = entered.reduce((s, e) => s + Math.max(e.qty, 0), 0)

  return (
    <>
      <PageHeader
        back={<BackLink to="/app/purchase-orders" label="Purchase orders" />}
        title={<span className="flex flex-wrap items-center gap-2.5">{p.reference}<POStatusBadge status={p.status} /></span>}
        description={<><Link to={`/app/suppliers/${p.supplier}`} className="hover:text-accent">{p.supplier_name}</Link> · {money(p.total_cost)} · expected {date(p.expected_date)}</>}
        actions={
          auth.can('manager') && (
            <>
              {(p.status === 'draft' || p.status === 'ordered') && (
                <Button icon={<XCircle className="size-4" />} onClick={() => setCancelOpen(true)}>Cancel</Button>
              )}
              {p.status === 'draft' && (
                <Button variant="primary" icon={<Send className="size-4" />} loading={action.isPending} onClick={() => action.mutate('mark-ordered')}>
                  Mark as ordered
                </Button>
              )}
            </>
          )
        }
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          <Panel
            title={canReceive ? 'Receive goods' : 'Items'}
            actions={canReceive && (
              <Button size="sm" onClick={() => setReceiving(Object.fromEntries(p.items.filter((i) => i.quantity_outstanding > 0).map((i) => [i.id, String(i.quantity_outstanding)])))}>
                Fill all outstanding
              </Button>
            )}
          >
            {canReceive && <p className="border-b border-line px-4 py-2.5 text-sm text-ink-2">Enter what arrived. You can receive part now and the rest later.</p>}
            <div className="overflow-x-auto">
              <table className="w-full text-left max-sm:block">
                <thead>
                  <tr className="border-b border-line text-xs text-ink-3 max-sm:hidden">
                    <th className="px-4 py-2 font-medium">Product</th>
                    <th className="px-4 py-2 text-right font-medium">Ordered</th>
                    <th className="px-4 py-2 text-right font-medium">Received</th>
                    <th className="px-4 py-2 text-right font-medium">Unit cost</th>
                    {canReceive && <th className="px-4 py-2 text-right font-medium">Receiving now</th>}
                  </tr>
                </thead>
                <tbody className="max-sm:block">
                  {p.items.map((i) => {
                    const over = overLines.some((o) => o.item.id === i.id)
                    return (
                      <tr key={i.id} className="border-b border-line last:border-0 max-sm:grid max-sm:grid-cols-3 max-sm:py-2">
                        <td className="px-4 py-2.5 max-sm:col-span-3 max-sm:py-1">
                          <Link to={`/app/products/${i.product}`} className="font-medium hover:text-accent">{i.product_name}</Link>
                          <span className="block text-xs whitespace-nowrap text-ink-3">{i.sku}</span>
                        </td>
                        <td className="num px-4 text-right max-sm:text-left"><span className="block text-xs text-ink-3 sm:hidden">Ordered</span>{count(i.quantity_ordered)}</td>
                        <td className="num px-4 text-right max-sm:text-left">
                          <span className="block text-xs text-ink-3 sm:hidden">Received</span>
                          <span className={i.quantity_outstanding === 0 ? 'text-success' : ''}>{count(i.quantity_received)}</span>
                        </td>
                        <td className="num px-4 text-right max-sm:text-left"><span className="block text-xs text-ink-3 sm:hidden">Unit cost</span>{money(i.unit_cost)}</td>
                        {canReceive && (
                          <td className="px-4 py-1.5 text-right max-sm:col-span-3">
                            {i.quantity_outstanding > 0 ? (
                              <span className="inline-flex flex-col items-end gap-0.5">
                                <Input
                                  aria-label={`Receive quantity for ${i.product_name}`}
                                  aria-invalid={over || undefined}
                                  type="number"
                                  min={0}
                                  max={i.quantity_outstanding}
                                  inputMode="numeric"
                                  placeholder="0"
                                  value={receiving[i.id] ?? ''}
                                  onChange={(e) => setReceiving((r) => ({ ...r, [i.id]: e.target.value }))}
                                  className="num w-24! text-right"
                                />
                                <span className={over ? 'text-xs text-danger' : 'text-xs text-ink-3'}>of {count(i.quantity_outstanding)} outstanding</span>
                              </span>
                            ) : (
                              <span className="text-sm text-ink-3">Complete</span>
                            )}
                          </td>
                        )}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {canReceive && (
              <div className="space-y-3 border-t border-line px-4 py-3">
                {receiveError && <Alert>{receiveError}</Alert>}
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <Field label="Delivery note" className="flex-1">
                    {(fp) => <Input {...fp} placeholder="e.g. Pallet 1 of 2, carton damaged" maxLength={255} value={note} onChange={(e) => setNote(e.target.value)} />}
                  </Field>
                  <Button
                    variant="primary"
                    icon={<PackagePlus className="size-4" />}
                    disabled={unitsEntered === 0 || overLines.length > 0}
                    loading={receive.isPending}
                    onClick={() => receive.mutate()}
                  >
                    {unitsEntered ? `Receive ${count(unitsEntered)} units` : 'Receive'}
                  </Button>
                </div>
              </div>
            )}
          </Panel>

          <Panel title="Receipts">
            {p.receipts.length === 0 ? (
              <p className="px-4 py-3.5 text-sm text-ink-3">Nothing received yet.</p>
            ) : (
              <ul className="divide-y divide-line">
                {p.receipts.map((r) => (
                  <li key={r.id} className="px-4 py-3">
                    <p className="text-sm">
                      <span className="font-medium">{dateTime(r.created_at)}</span>
                      <span className="text-ink-2"> · {r.received_by_name ?? 'Unknown'}</span>
                    </p>
                    {r.note && <p className="text-sm text-ink-2">{r.note}</p>}
                    <ul className="mt-1 text-sm text-ink-2">
                      {r.items.map((ri) => (
                        <li key={ri.id} className="num">{count(ri.quantity)} × {ri.product_name}</li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
        <aside className="space-y-5">
          <Panel title="Summary">
            <Facts
              items={[
                ['Units received', `${count(totals.received)} / ${count(totals.ordered)}`],
                ['Total cost', money(p.total_cost)],
                ['Created', dateTime(p.created_at)],
                ['Ordered', dateTime(p.ordered_at)],
                ['Fully received', dateTime(p.received_at)],
                ['Created by', p.created_by_name ?? '—'],
              ]}
            />
            {p.notes && <p className="border-t border-line px-4 py-3 text-sm whitespace-pre-line text-ink-2">{p.notes}</p>}
          </Panel>
        </aside>
      </div>

      <Dialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title={`Cancel ${p.reference}?`}
        description="The supplier order is closed and no goods can be received against it. This can’t be undone."
        footer={
          <>
            <Button variant="ghost" onClick={() => setCancelOpen(false)}>Keep it</Button>
            <Button variant="danger" loading={action.isPending} onClick={() => action.mutate('cancel')}>Cancel purchase order</Button>
          </>
        }
      />
    </>
  )
}

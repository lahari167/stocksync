import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Check, PackageCheck, Printer, XCircle } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Dialog, useToast } from '../../components/overlay'
import { Button, ErrorState, Facts, Field, LinkButton, OrderStatusBadge, PageHeader, Panel, Spinner, Textarea } from '../../components/ui'
import { api, ApiError, newIdempotencyKey } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { count, dateTime, money } from '../../lib/format'
import { invalidateStock, keys } from '../../lib/queries'
import type { Order } from '../../lib/types'
import { BackLink } from '../products/ProductDetail'

type Action = 'confirm' | 'fulfill' | 'cancel'

export default function OrderDetail() {
  const { id = '' } = useParams()
  const auth = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const [cancelOpen, setCancelOpen] = useState(false)
  const [reason, setReason] = useState('')

  const order = useQuery({ queryKey: keys.order(id), queryFn: () => api<Order>(`/orders/${id}`) })

  const transition = useMutation({
    mutationFn: (action: Action) =>
      api<Order>(`/orders/${id}/${action}`, {
        method: 'POST',
        idempotencyKey: newIdempotencyKey(),
        body: action === 'cancel' ? { reason } : undefined,
      }),
    onSuccess: (o, action) => {
      qc.setQueryData(keys.order(id), o)
      invalidateStock(qc)
      setCancelOpen(false)
      toast.success(
        action === 'confirm' ? `${o.reference} confirmed` : action === 'fulfill' ? `${o.reference} fulfilled and stock shipped` : `${o.reference} cancelled; reserved stock released`,
      )
    },
    onError: (e) => {
      toast.error(e instanceof ApiError ? e.message : 'Could not update the order')
      void order.refetch()
    },
  })

  if (order.isError) return <ErrorState error={order.error} onRetry={() => void order.refetch()} />
  if (!order.data) return <Spinner />
  const o = order.data
  const open = o.status === 'pending' || o.status === 'confirmed'

  const steps: { label: string; at: string | null; done: boolean }[] = [
    { label: 'Placed', at: o.created_at, done: true },
    { label: 'Confirmed', at: o.confirmed_at, done: !!o.confirmed_at },
    { label: o.status === 'cancelled' ? 'Cancelled' : 'Fulfilled', at: o.status === 'cancelled' ? o.cancelled_at : o.fulfilled_at, done: o.status === 'cancelled' || o.status === 'fulfilled' },
  ]

  return (
    <>
      <PageHeader
        back={<BackLink to="/app/orders" label="Orders" />}
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            {o.reference}
            <OrderStatusBadge status={o.status} />
          </span>
        }
        description={`${o.customer_name} · placed ${dateTime(o.created_at)}`}
        actions={
          <>
            <LinkButton to={`/app/orders/${o.id}/invoice`} icon={<Printer className="size-4" />}>
              Invoice
            </LinkButton>
            {open && auth.can('manager') && (
              <Button icon={<XCircle className="size-4" />} onClick={() => setCancelOpen(true)}>
                Cancel order
              </Button>
            )}
            {o.status === 'pending' && (
              <Button variant="primary" icon={<Check className="size-4" />} loading={transition.isPending && transition.variables === 'confirm'} onClick={() => transition.mutate('confirm')}>
                Confirm order
              </Button>
            )}
            {o.status === 'confirmed' && (
              <Button variant="primary" icon={<PackageCheck className="size-4" />} loading={transition.isPending && transition.variables === 'fulfill'} onClick={() => transition.mutate('fulfill')}>
                Mark fulfilled
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          <Panel title="Items">
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-line text-xs text-ink-3">
                    <th className="px-4 py-2 font-medium">Product</th>
                    <th className="px-4 py-2 text-right font-medium">Qty</th>
                    <th className="px-4 py-2 text-right font-medium">Price</th>
                    <th className="px-4 py-2 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {o.items.map((i) => (
                    <tr key={i.id} className="border-b border-line">
                      <td className="px-4 py-2.5">
                        <Link to={`/app/products/${i.product}`} className="font-medium hover:text-accent">
                          {i.product_name}
                        </Link>
                        <span className="block text-xs whitespace-nowrap text-ink-3">{i.sku}</span>
                      </td>
                      <td className="num px-4 text-right">{count(i.quantity)}</td>
                      <td className="num px-4 text-right">{money(i.unit_price)}</td>
                      <td className="num px-4 text-right font-medium">{money(i.line_total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <dl className="num ml-auto max-w-xs space-y-1.5 px-4 py-3 text-sm">
              <div className="flex justify-between">
                <dt className="text-ink-2">Subtotal</dt>
                <dd>{money(o.subtotal)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-2">Tax ({Number(o.tax_rate)}%)</dt>
                <dd>{money(o.tax_amount)}</dd>
              </div>
              <div className="flex justify-between border-t border-line pt-2 text-base font-semibold">
                <dt>Total</dt>
                <dd>{money(o.total)}</dd>
              </div>
            </dl>
          </Panel>

          <Panel title="Progress">
            <ol className="flex flex-col gap-0 px-4 py-4 sm:flex-row sm:gap-0">
              {steps.map((s, i) => (
                <li key={s.label} className="flex flex-1 items-start gap-2.5 pb-3 sm:pb-0">
                  <span
                    className={clsx(
                      'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border',
                      s.done ? (o.status === 'cancelled' && i === 2 ? 'border-ink-3 bg-ink-3 text-white' : 'border-accent bg-accent text-white') : 'border-line-strong',
                    )}
                  >
                    {s.done && <Check className="size-3" />}
                  </span>
                  <span>
                    <span className={clsx('block text-sm font-medium', !s.done && 'text-ink-3')}>{s.label}</span>
                    <span className="num text-xs text-ink-3">{s.at ? dateTime(s.at) : 'Not yet'}</span>
                  </span>
                </li>
              ))}
            </ol>
            {o.status === 'cancelled' && o.cancel_reason && <p className="border-t border-line px-4 py-3 text-sm text-ink-2">Reason: {o.cancel_reason}</p>}
          </Panel>
        </div>

        <aside className="space-y-5">
          <Panel title="Customer">
            <div className="space-y-1 px-4 py-3.5 text-sm">
              <p className="font-medium text-ink">{o.customer_name}</p>
              {o.customer_email && <p className="text-ink-2">{o.customer_email}</p>}
              {o.customer_phone && <p className="text-ink-2">{o.customer_phone}</p>}
              {o.shipping_address && <p className="pt-1 whitespace-pre-line text-ink-2">{o.shipping_address}</p>}
            </div>
          </Panel>
          {auth.can('manager') && (
            <Panel title="Profitability">
              <Facts
                items={[
                  ['Revenue (excl. tax)', money(o.subtotal)],
                  ['Cost of goods', money(o.total_cost)],
                  ['Gross profit', money(o.gross_profit)],
                ]}
              />
            </Panel>
          )}
          <Panel title="Details">
            <Facts items={[['Created by', o.created_by_name ?? '—'], ['Last updated', dateTime(o.updated_at)]]} />
            {o.notes && <p className="border-t border-line px-4 py-3 text-sm whitespace-pre-line text-ink-2">{o.notes}</p>}
          </Panel>
        </aside>
      </div>

      <Dialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title={`Cancel ${o.reference}?`}
        description="Reserved stock goes back to available. This can’t be undone."
        footer={
          <>
            <Button variant="ghost" onClick={() => setCancelOpen(false)}>
              Keep order
            </Button>
            <Button variant="danger" loading={transition.isPending} onClick={() => transition.mutate('cancel')}>
              Cancel order
            </Button>
          </>
        }
      >
        <Field label="Reason" hint="Optional. Recorded in the audit log.">
          {(p) => <Textarea {...p} rows={2} maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
      </Dialog>
    </>
  )
}

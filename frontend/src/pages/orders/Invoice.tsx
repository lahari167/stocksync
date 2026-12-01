import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, Printer } from 'lucide-react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { Logo } from '../../components/Logo'
import { Button, ErrorState, Spinner } from '../../components/ui'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { count, date, money } from '../../lib/format'
import { keys } from '../../lib/queries'
import type { Order } from '../../lib/types'

export default function Invoice() {
  const { id = '' } = useParams()
  const auth = useAuth()
  const order = useQuery({
    queryKey: keys.order(id),
    queryFn: () => api<Order>(`/orders/${id}`),
    enabled: auth.status === 'authenticated',
  })

  if (auth.status === 'loading') return <Spinner />
  if (auth.status === 'anonymous') return <Navigate to="/login" replace state={{ from: `/app/orders/${id}/invoice` }} />
  if (order.isError) return <ErrorState error={order.error} onRetry={() => void order.refetch()} />
  if (!order.data) return <Spinner />
  const o = order.data
  const org = auth.user.organization

  return (
    <div className="min-h-dvh bg-canvas py-6 print:bg-white print:py-0">
      <div className="mx-auto mb-4 flex max-w-[800px] items-center justify-between px-4 print:hidden">
        <Link to={`/app/orders/${o.id}`} className="inline-flex items-center gap-1 text-sm text-ink-2 hover:text-ink">
          <ChevronLeft className="size-4" /> Back to {o.reference}
        </Link>
        <Button variant="primary" icon={<Printer className="size-4" />} onClick={() => window.print()}>
          Print or save PDF
        </Button>
      </div>
      <article className="mx-auto max-w-[800px] border border-line bg-surface px-8 py-10 shadow-panel sm:px-12 print:border-0 print:px-0 print:shadow-none">
        <header className="flex flex-wrap items-start justify-between gap-6 border-b border-line pb-6">
          <div>
            <Logo />
            <p className="mt-3 text-lg font-semibold">{org.name}</p>
            <p className="text-sm whitespace-pre-line text-ink-2">{org.address}</p>
            <p className="text-sm text-ink-2">{[org.email, org.phone].filter(Boolean).join(' · ')}</p>
            {org.tax_id && <p className="text-sm text-ink-2">Tax ID {org.tax_id}</p>}
          </div>
          <div className="sm:text-right">
            <h1 className="text-xl font-semibold">Invoice</h1>
            <dl className="num mt-2 space-y-0.5 text-sm">
              <div className="flex gap-3 sm:justify-end">
                <dt className="text-ink-2">Number</dt>
                <dd className="font-medium">{o.reference}</dd>
              </div>
              <div className="flex gap-3 sm:justify-end">
                <dt className="text-ink-2">Date</dt>
                <dd>{date(o.created_at)}</dd>
              </div>
              <div className="flex gap-3 sm:justify-end">
                <dt className="text-ink-2">Status</dt>
                <dd className="capitalize">{o.status}</dd>
              </div>
            </dl>
          </div>
        </header>

        <section className="py-6">
          <h2 className="text-xs font-medium text-ink-3 uppercase">Bill to</h2>
          <p className="mt-1 font-medium">{o.customer_name}</p>
          <p className="text-sm whitespace-pre-line text-ink-2">{[o.shipping_address, o.customer_email, o.customer_phone].filter(Boolean).join('\n')}</p>
        </section>

        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-y border-line text-xs text-ink-3">
              <th className="py-2 font-medium">Item</th>
              <th className="py-2 text-right font-medium">Qty</th>
              <th className="py-2 text-right font-medium">Unit price</th>
              <th className="py-2 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody>
            {o.items.map((i) => (
              <tr key={i.id} className="border-b border-line">
                <td className="py-2.5">
                  {i.product_name}
                  <span className="block text-xs whitespace-nowrap text-ink-3">{i.sku}</span>
                </td>
                <td className="num text-right">{count(i.quantity)}</td>
                <td className="num text-right">{money(i.unit_price)}</td>
                <td className="num text-right">{money(i.line_total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className="num mt-4 ml-auto max-w-[260px] space-y-1 text-sm">
          <div className="flex justify-between">
            <dt className="text-ink-2">Subtotal</dt>
            <dd>{money(o.subtotal)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-ink-2">Tax ({Number(o.tax_rate)}%)</dt>
            <dd>{money(o.tax_amount)}</dd>
          </div>
          <div className="flex justify-between border-t border-ink pt-2 text-base font-semibold">
            <dt>Total due</dt>
            <dd>{money(o.total)}</dd>
          </div>
        </dl>
        {o.status === 'cancelled' && <p className="mt-6 text-sm font-medium text-danger">This order was cancelled and is not payable.</p>}
        <footer className="mt-10 border-t border-line pt-4 text-xs text-ink-3">Thank you for your business.</footer>
      </article>
    </div>
  )
}

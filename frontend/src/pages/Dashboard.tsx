import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { ArrowDownRight, ArrowUpRight, Plus } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ChartLegend, SalesChart } from '../components/SalesChart'
import { Segmented } from '../components/table'
import { EmptyState, ErrorState, LinkButton, OrderStatusBadge, PageHeader, Panel, Skeleton, StockBadge } from '../components/ui'
import { api, toQuery } from '../lib/api'
import { useUser } from '../lib/auth'
import { count, isoDate, money, percentChange, relative, signed } from '../lib/format'
import { keys } from '../lib/queries'
import type { Movement, OrderListItem, Overview, Paginated, SalesTrend, StockAlert, TopProduct } from '../lib/types'
import { MOVEMENT_LABEL } from './products/movementLabels'

const RANGES = { '7': 7, '30': 30, '90': 90 } as const
type RangeKey = keyof typeof RANGES

function Delta({ current, previous }: { current: string; previous: string }) {
  const pct = percentChange(current, previous)
  if (pct === null) return <span className="text-ink-3">No prior period</span>
  const up = pct >= 0
  return (
    <span className={clsx('inline-flex items-center gap-0.5 font-medium', up ? 'text-success' : 'text-danger')}>
      {up ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}
      {Math.abs(pct).toFixed(1)}%<span className="ml-1 font-normal text-ink-3">vs prior 30 days</span>
    </span>
  )
}

function Stat({ label, value, sub, to }: { label: string; value: ReactNode; sub?: ReactNode; to?: string }) {
  const body = (
    <>
      <p className="text-sm text-ink-2">{label}</p>
      <p className="num mt-1 text-xl font-semibold tracking-[-0.01em] text-ink">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-ink-3">{sub}</p>}
    </>
  )
  return to ? (
    <Link to={to} className="block px-4 py-3.5 transition-colors hover:bg-canvas">
      {body}
    </Link>
  ) : (
    <div className="px-4 py-3.5">{body}</div>
  )
}

export default function Dashboard() {
  const user = useUser()
  const navigate = useNavigate()
  const [range, setRange] = useState<RangeKey>('30')
  const today = new Date()
  const from = new Date(today)
  from.setDate(today.getDate() - RANGES[range] + 1)

  const overview = useQuery({ queryKey: [...keys.analytics, 'overview'], queryFn: () => api<Overview>('/analytics/overview') })
  const trend = useQuery({
    queryKey: [...keys.analytics, 'sales', range],
    queryFn: () =>
      api<SalesTrend>(
        `/analytics/sales${toQuery({ date_from: isoDate(from), date_to: isoDate(today), interval: range === '90' ? 'week' : 'day' })}`,
      ),
    placeholderData: (p) => p,
  })
  const alerts = useQuery({ queryKey: [...keys.analytics, 'alerts'], queryFn: () => api<{ results: StockAlert[] }>('/analytics/stock-alerts') })
  const top = useQuery({ queryKey: [...keys.analytics, 'top', 30], queryFn: () => api<{ results: TopProduct[] }>('/analytics/top-products?limit=5') })
  const recentOrders = useQuery({
    queryKey: [...keys.orders, 'recent'],
    queryFn: () => api<Paginated<OrderListItem>>('/orders?page_size=6'),
  })
  const recentMoves = useQuery({
    queryKey: [...keys.movements, 'recent'],
    queryFn: () => api<Paginated<Movement>>('/movements?page_size=8'),
  })

  const o = overview.data
  const firstName = user.full_name.split(' ')[0]

  return (
    <>
      <PageHeader
        title={`Good to see you, ${firstName}`}
        description={`Here’s ${user.organization.name} as of ${new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}.`}
        actions={
          <>
            {user.role !== 'staff' && (
              <LinkButton to="/app/purchase-orders/new" variant="secondary">
                New purchase order
              </LinkButton>
            )}
            <LinkButton to="/app/orders/new" variant="primary" icon={<Plus className="size-4" />}>
              New order
            </LinkButton>
          </>
        }
      />

      <section
        aria-label="Key figures"
        className="mb-5 grid grid-cols-2 divide-line overflow-hidden rounded-lg border border-line bg-surface shadow-panel md:grid-cols-3 xl:grid-cols-5 [&>*]:border-line max-md:[&>*:nth-child(odd)]:border-r max-xl:md:[&>*:not(:nth-child(3n))]:border-r xl:[&>*:not(:last-child)]:border-r [&>*:not(:nth-last-child(-n+1))]:border-b xl:[&>*]:border-b-0 md:[&>*:nth-child(n+4)]:border-b-0 max-md:[&>*:nth-child(n+5)]:border-b-0"
      >
        {overview.isError ? (
          <div className="col-span-full">
            <ErrorState error={overview.error} onRetry={() => void overview.refetch()} />
          </div>
        ) : !o ? (
          Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="space-y-2 px-4 py-3.5">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-6 w-28" />
              <Skeleton className="h-3 w-24" />
            </div>
          ))
        ) : (
          <>
            <Stat
              label="Revenue, 30 days"
              value={money(o.sales_30d.revenue)}
              sub={<Delta current={o.sales_30d.revenue} previous={o.sales_prev_30d.revenue} />}
              to="/app/analytics"
            />
            <Stat
              label="Gross profit"
              value={money(o.sales_30d.profit)}
              sub={o.sales_30d.margin_percent !== null ? `${o.sales_30d.margin_percent}% margin` : 'No sales yet'}
              to="/app/analytics"
            />
            <Stat
              label="Inventory value at cost"
              value={money(o.inventory.cost_value)}
              sub={`${money(o.inventory.retail_value)} at retail`}
              to="/app/products"
            />
            <Stat
              label="Orders to ship"
              value={count(o.orders.pending + o.orders.confirmed)}
              sub={`${o.orders.pending} pending · ${o.orders.confirmed} confirmed`}
              to="/app/orders?status=pending"
            />
            <Stat
              label="Stock alerts"
              value={count(o.inventory.low_stock + o.inventory.out_of_stock)}
              sub={`${o.inventory.low_stock} low · ${o.inventory.out_of_stock} out of stock`}
              to="/app/products?stock_status=low_stock"
            />
          </>
        )}
      </section>

      <Panel
        className="mb-5"
        title="Sales"
        actions={
          <Segmented
            label="Date range"
            value={range}
            onChange={setRange}
            options={[
              { value: '7', label: '7 days' },
              { value: '30', label: '30 days' },
              { value: '90', label: '90 days' },
            ]}
          />
        }
      >
        <div className="px-2 pt-3 pb-2 sm:px-4">
          {trend.isError ? (
            <ErrorState error={trend.error} onRetry={() => void trend.refetch()} />
          ) : !trend.data ? (
            <Skeleton className="h-[260px] w-full" />
          ) : (
            <>
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2 px-2">
                <p className="num text-sm text-ink-2">
                  <span className="font-semibold text-ink">{money(trend.data.totals.revenue)}</span> revenue ·{' '}
                  <span className="font-semibold text-ink">{money(trend.data.totals.profit)}</span> gross profit ·{' '}
                  {count(trend.data.totals.orders)} orders
                </p>
                <ChartLegend />
              </div>
              <SalesChart data={trend.data} />
            </>
          )}
        </div>
      </Panel>

      <div className="mb-5 grid gap-5 lg:grid-cols-2">
        <Panel
          title="Needs restocking"
          actions={
            <Link to="/app/products?stock_status=low_stock" className="text-sm font-medium text-accent hover:underline">
              View all
            </Link>
          }
        >
          {alerts.isError ? (
            <ErrorState error={alerts.error} onRetry={() => void alerts.refetch()} />
          ) : !alerts.data ? (
            <ListSkeleton />
          ) : alerts.data.results.length === 0 ? (
            <EmptyState title="Everything is above its threshold" description="Products appear here when available stock runs low." />
          ) : (
            <ul className="divide-y divide-line">
              {alerts.data.results.slice(0, 6).map((a) => (
                <li key={a.id}>
                  <Link to={`/app/products/${a.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-canvas">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-ink">{a.name}</p>
                      <p className="text-xs text-ink-3">
                        {a.sku} · threshold {a.low_stock_threshold}
                      </p>
                    </div>
                    <span className="num text-sm text-ink-2">{a.available} available</span>
                    <StockBadge status={a.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="Best sellers, 30 days"
          actions={
            <Link to="/app/analytics" className="text-sm font-medium text-accent hover:underline">
              Reports
            </Link>
          }
        >
          {top.isError ? (
            <ErrorState error={top.error} onRetry={() => void top.refetch()} />
          ) : !top.data ? (
            <ListSkeleton />
          ) : top.data.results.length === 0 ? (
            <EmptyState title="No fulfilled orders yet" description="Best sellers are ranked by units shipped." />
          ) : (
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-line text-xs text-ink-3">
                  <th className="px-4 py-2 font-medium">Product</th>
                  <th className="px-4 py-2 text-right font-medium">Units</th>
                  <th className="px-4 py-2 text-right font-medium">Revenue</th>
                </tr>
              </thead>
              <tbody>
                {top.data.results.map((t, i) => (
                  <tr
                    key={t.product_id}
                    className="cursor-pointer border-b border-line last:border-0 hover:bg-canvas"
                    onClick={() => navigate(`/app/products/${t.product_id}`)}
                  >
                    <td className="px-4 py-2.5">
                      <span className="num mr-2 text-ink-3">{i + 1}</span>
                      <span className="font-medium">{t.name}</span>
                    </td>
                    <td className="num px-4 text-right">{count(t.units)}</td>
                    <td className="num px-4 text-right">{money(t.revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel
          title="Recent orders"
          actions={
            <Link to="/app/orders" className="text-sm font-medium text-accent hover:underline">
              All orders
            </Link>
          }
        >
          {recentOrders.isError ? (
            <ErrorState error={recentOrders.error} onRetry={() => void recentOrders.refetch()} />
          ) : !recentOrders.data ? (
            <ListSkeleton />
          ) : recentOrders.data.results.length === 0 ? (
            <EmptyState title="No orders yet" action={<LinkButton to="/app/orders/new" size="sm">Create an order</LinkButton>} />
          ) : (
            <ul className="divide-y divide-line">
              {recentOrders.data.results.map((ord) => (
                <li key={ord.id}>
                  <Link to={`/app/orders/${ord.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-canvas">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">
                        {ord.reference} · {ord.customer_name}
                      </p>
                      <p className="text-xs text-ink-3">{relative(ord.created_at)}</p>
                    </div>
                    <span className="num text-sm">{money(ord.total)}</span>
                    <OrderStatusBadge status={ord.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Stock movements">
          {recentMoves.isError ? (
            <ErrorState error={recentMoves.error} onRetry={() => void recentMoves.refetch()} />
          ) : !recentMoves.data ? (
            <ListSkeleton />
          ) : recentMoves.data.results.length === 0 ? (
            <EmptyState title="No stock movements yet" />
          ) : (
            <ul className="divide-y divide-line">
              {recentMoves.data.results.map((m) => {
                const delta = m.on_hand_delta || m.reserved_delta
                return (
                  <li key={m.id}>
                    <Link to={`/app/products/${m.product}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-canvas">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{m.product_name}</p>
                        <p className="truncate text-xs text-ink-3">
                          {MOVEMENT_LABEL[m.movement_type]}
                          {m.reference_label && ` · ${m.reference_label}`} · {relative(m.created_at)}
                        </p>
                      </div>
                      <span
                        className={clsx(
                          'num text-sm font-medium',
                          m.on_hand_delta > 0 ? 'text-success' : m.on_hand_delta < 0 ? 'text-ink' : 'text-ink-2',
                        )}
                      >
                        {signed(delta)}
                        {m.on_hand_delta === 0 && <span className="ml-1 font-normal text-ink-3">reserved</span>}
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
        </Panel>
      </div>
    </>
  )
}

function ListSkeleton() {
  return (
    <div className="space-y-3 px-4 py-3.5">
      {Array.from({ length: 5 }).map((_, i) => (
        <div key={i} className="flex justify-between gap-4">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-4 w-16" />
        </div>
      ))}
    </div>
  )
}

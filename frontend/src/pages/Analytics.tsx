import { useQuery } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChartLegend, SalesChart } from '../components/SalesChart'
import { Segmented } from '../components/table'
import { Alert, Button, EmptyState, ErrorState, Input, PageHeader, Panel, Select, Spinner } from '../components/ui'
import { api, toQuery } from '../lib/api'
import { count, isoDate, money, shortDate } from '../lib/format'
import { keys } from '../lib/queries'
import type { SalesTrend, TopProduct } from '../lib/types'

type Preset = '7' | '30' | '90' | '365' | 'custom'
type CategoryRow = { category: string; products: number; units: number; value: string }

function daysAgo(n: number) {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return isoDate(d)
}

function downloadCsv(name: string, rows: (string | number)[][]) {
  const text = rows
    .map((r) =>
      r
        .map((v) => {
          let s = String(v)
          if (/^[=+@\t\r]/.test(s)) s = `'${s}`
          return `"${s.replace(/"/g, '""')}"`
        })
        .join(','),
    )
    .join('\n')
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

export default function Analytics() {
  const [preset, setPreset] = useState<Preset>('30')
  const [from, setFrom] = useState(daysAgo(29))
  const [to, setTo] = useState(isoDate(new Date()))
  const [interval, setInterval] = useState<'day' | 'week' | 'month'>('day')

  const choose = (p: Preset) => {
    setPreset(p)
    if (p === 'custom') return
    setFrom(daysAgo(Number(p) - 1))
    setTo(isoDate(new Date()))
    setInterval(p === '365' ? 'month' : p === '90' ? 'week' : 'day')
  }

  const validRange = !!from && !!to && from <= to
  const params = { date_from: from, date_to: to }
  const trend = useQuery({
    queryKey: [...keys.analytics, 'report', from, to, interval],
    queryFn: () => api<SalesTrend>(`/analytics/sales${toQuery({ ...params, interval })}`),
    enabled: validRange,
    placeholderData: (p) => p,
  })
  const top = useQuery({
    queryKey: [...keys.analytics, 'report-top', from, to],
    queryFn: () => api<{ results: TopProduct[] }>(`/analytics/top-products${toQuery({ ...params, limit: 15 })}`),
    enabled: validRange,
    placeholderData: (p) => p,
  })
  const categories = useQuery({
    queryKey: [...keys.analytics, 'categories'],
    queryFn: () => api<{ results: CategoryRow[] }>('/analytics/categories'),
  })

  const t = trend.data?.totals
  const totalValue = categories.data?.results.reduce((s, c) => s + Number(c.value), 0) ?? 0

  return (
    <>
      <PageHeader
        title="Analytics"
        description="Revenue counts fulfilled orders, excluding tax. Profit uses the unit cost recorded on each order line."
        actions={
          <Button
            icon={<Download className="size-4" />}
            disabled={!trend.data}
            onClick={() =>
              trend.data &&
              downloadCsv(`stocksync-sales-${from}-${to}.csv`, [
                ['period', 'orders', 'revenue', 'cost_of_goods', 'gross_profit'],
                ...trend.data.series.map((s) => [s.period, s.orders, s.revenue, s.cost, s.profit]),
              ])
            }
          >
            Export sales CSV
          </Button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Segmented
          label="Date range"
          value={preset}
          onChange={choose}
          options={[
            { value: '7', label: '7 days' },
            { value: '30', label: '30 days' },
            { value: '90', label: '90 days' },
            { value: '365', label: '1 year' },
            { value: 'custom', label: 'Custom' },
          ]}
        />
        <Input type="date" aria-label="From date" className="w-auto!" value={from} max={to} onChange={(e) => { setFrom(e.target.value); setPreset('custom') }} />
        <span className="text-sm text-ink-3">to</span>
        <Input type="date" aria-label="To date" className="w-auto!" value={to} min={from} onChange={(e) => { setTo(e.target.value); setPreset('custom') }} />
        <Select aria-label="Group by" className="w-auto!" value={interval} onChange={(e) => setInterval(e.target.value as 'day')}>
          <option value="day">By day</option>
          <option value="week">By week</option>
          <option value="month">By month</option>
        </Select>
      </div>
      {!validRange && <div className="mb-4"><Alert tone="warning">The start date must be on or before the end date.</Alert></div>}

      <Panel className="mb-5" title="Sales trend" actions={<ChartLegend />}>
        {trend.isError ? (
          <ErrorState error={trend.error} onRetry={() => void trend.refetch()} />
        ) : !trend.data || !t ? (
          <Spinner />
        ) : (
          <>
            <dl className="grid grid-cols-2 border-b border-line md:grid-cols-5">
              {[
                ['Revenue', money(t.revenue)],
                ['Cost of goods', money(t.cost)],
                ['Gross profit', money(t.profit)],
                ['Margin', t.margin_percent === null ? '—' : `${t.margin_percent}%`],
                ['Orders · average', `${count(t.orders)} · ${money(t.average_order_value)}`],
              ].map(([label, value]) => (
                <div key={label} className="border-line px-4 py-3 md:border-r md:last:border-r-0">
                  <dt className="text-sm text-ink-2">{label}</dt>
                  <dd className="num mt-0.5 text-lg font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
            <div className="px-2 pt-3 pb-2 sm:px-4">
              {t.orders === 0 ? <EmptyState title="No fulfilled orders in this range" /> : <SalesChart data={trend.data} height={300} />}
            </div>
          </>
        )}
      </Panel>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Panel title="Best-selling products">
          {top.isError ? (
            <ErrorState error={top.error} onRetry={() => void top.refetch()} />
          ) : !top.data ? (
            <Spinner />
          ) : top.data.results.length === 0 ? (
            <EmptyState title="No sales in this range" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-line text-xs text-ink-3">
                    <th className="px-4 py-2 font-medium">Product</th>
                    <th className="px-4 py-2 text-right font-medium">Units</th>
                    <th className="px-4 py-2 text-right font-medium">Revenue</th>
                    <th className="px-4 py-2 text-right font-medium">Gross profit</th>
                  </tr>
                </thead>
                <tbody>
                  {top.data.results.map((r) => (
                    <tr key={r.product_id} className="border-b border-line last:border-0">
                      <td className="px-4 py-2.5">
                        <Link to={`/app/products/${r.product_id}`} className="font-medium hover:text-accent">{r.name}</Link>
                        <span className="block text-xs whitespace-nowrap text-ink-3">{r.sku}</span>
                      </td>
                      <td className="num px-4 text-right">{count(r.units)}</td>
                      <td className="num px-4 text-right">{money(r.revenue)}</td>
                      <td className="num px-4 text-right">{money(r.profit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
        <Panel title="Inventory value by category">
          {categories.isError ? (
            <ErrorState error={categories.error} onRetry={() => void categories.refetch()} />
          ) : !categories.data ? (
            <Spinner />
          ) : categories.data.results.length === 0 ? (
            <EmptyState title="No categories yet" />
          ) : (
            <ul className="divide-y divide-line">
              {categories.data.results.map((c) => {
                const share = totalValue ? (Number(c.value) / totalValue) * 100 : 0
                return (
                  <li key={c.category} className="px-4 py-3">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="font-medium">{c.category}</span>
                      <span className="num">{money(c.value)}</span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-hover" aria-hidden>
                      <div className="h-full bg-accent" style={{ width: `${share}%` }} />
                    </div>
                    <p className="num mt-1 text-xs text-ink-3">{count(c.products)} products · {count(c.units)} units · {share.toFixed(0)}% of value</p>
                  </li>
                )
              })}
            </ul>
          )}
        </Panel>
      </div>

      {trend.data && trend.data.totals.orders > 0 && (
        <Panel className="mt-5" title="Period detail">
          <div className="max-h-96 overflow-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="text-xs text-ink-3">
                  {['Period', 'Orders', 'Revenue', 'Cost', 'Profit'].map((h, i) => (
                    <th key={h} className={`sticky top-0 border-b border-line bg-surface px-4 py-2 font-medium ${i ? 'text-right' : ''}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[...trend.data.series].reverse().map((s) => (
                  <tr key={s.period} className="border-b border-line last:border-0">
                    <td className="px-4 py-2">{shortDate(s.period)}</td>
                    <td className="num px-4 text-right">{count(s.orders)}</td>
                    <td className="num px-4 text-right">{money(s.revenue)}</td>
                    <td className="num px-4 text-right">{money(s.cost)}</td>
                    <td className="num px-4 text-right">{money(s.profit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </>
  )
}

import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { money, shortDate } from '../lib/format'
import type { SalesTrend } from '../lib/types'

type Point = { period: string; revenue: number; profit: number; orders: number }

function ChartTooltip({ active, payload }: { active?: boolean; payload?: { payload: Point }[] }) {
  const p = payload?.[0]?.payload
  if (!active || !p) return null
  return (
    <div className="rounded-md border border-line bg-surface px-3 py-2 text-sm shadow-float">
      <p className="font-medium text-ink">{shortDate(p.period)}</p>
      <dl className="num mt-1 grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5 text-ink-2">
        <dt className="flex items-center gap-1.5">
          <span className="size-2 rounded-sm bg-accent" />
          Revenue
        </dt>
        <dd className="text-right text-ink">{money(p.revenue)}</dd>
        <dt className="flex items-center gap-1.5">
          <span className="h-0.5 w-2 bg-success" />
          Gross profit
        </dt>
        <dd className="text-right text-ink">{money(p.profit)}</dd>
        <dt className="pl-3.5">Orders</dt>
        <dd className="text-right text-ink">{p.orders}</dd>
      </dl>
    </div>
  )
}

export function SalesChart({ data, height = 260 }: { data: SalesTrend; height?: number }) {
  const points: Point[] = data.series.map((s) => ({
    period: s.period,
    revenue: Number(s.revenue),
    profit: Number(s.profit),
    orders: s.orders,
  }))
  const tickEvery = Math.max(1, Math.ceil(points.length / 8))
  return (
    <div style={{ height }} role="img" aria-label={`Revenue and gross profit by ${data.interval} from ${data.date_from} to ${data.date_to}`}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="#E4E7EC" />
          <XAxis
            dataKey="period"
            tickFormatter={shortDate}
            interval={tickEvery - 1}
            tick={{ fill: '#667085', fontSize: 12 }}
            tickLine={false}
            axisLine={{ stroke: '#E4E7EC' }}
            minTickGap={12}
          />
          <YAxis
            tickFormatter={(v: number) => money(v, { compact: true })}
            tick={{ fill: '#667085', fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            width={56}
          />
          <Tooltip content={<ChartTooltip />} cursor={{ fill: '#F2F4F7' }} />
          <Bar dataKey="revenue" fill="#2563EB" radius={[2, 2, 0, 0]} maxBarSize={28} isAnimationActive={false} />
          <Line
            dataKey="profit"
            type="monotone"
            stroke="#157F3B"
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}

export function ChartLegend() {
  return (
    <div className="flex items-center gap-4 text-xs text-ink-2">
      <span className="inline-flex items-center gap-1.5">
        <span className="size-2.5 rounded-sm bg-accent" /> Revenue
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="h-0.5 w-3 bg-success" /> Gross profit
      </span>
    </div>
  )
}

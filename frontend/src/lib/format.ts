let currency = 'USD'

export function setCurrency(code: string) {
  currency = code || 'USD'
}

const moneyCache = new Map<string, Intl.NumberFormat>()

function moneyFormatter(compact: boolean): Intl.NumberFormat {
  const key = `${currency}:${compact}`
  let f = moneyCache.get(key)
  if (!f) {
    f = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      ...(compact ? { notation: 'compact', maximumFractionDigits: 1 } : {}),
    })
    moneyCache.set(key, f)
  }
  return f
}

/** Formats a decimal string from the API without float drift in display. */
export function money(value: string | number | null | undefined, opts: { compact?: boolean } = {}): string {
  if (value === null || value === undefined || value === '') return '—'
  const n = typeof value === 'number' ? value : Number(value)
  if (Number.isNaN(n)) return '—'
  return moneyFormatter(!!opts.compact).format(n)
}

const intFormat = new Intl.NumberFormat('en-US')
export function count(n: number | null | undefined): string {
  return n === null || n === undefined ? '—' : intFormat.format(n)
}

export function signed(n: number): string {
  if (n === 0) return '0'
  return n > 0 ? `+${intFormat.format(n)}` : `−${intFormat.format(Math.abs(n))}`
}

const dateFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
const dateTimeFmt = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})
const shortDateFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })

export function date(value: string | null | undefined): string {
  if (!value) return '—'
  // Plain dates (YYYY-MM-DD) are calendar dates, not instants.
  const d = value.length === 10 ? new Date(`${value}T00:00:00`) : new Date(value)
  return dateFmt.format(d)
}

export function dateTime(value: string | null | undefined): string {
  return value ? dateTimeFmt.format(new Date(value)) : '—'
}

export function shortDate(value: string): string {
  const d = value.length === 10 ? new Date(`${value}T00:00:00`) : new Date(value)
  return shortDateFmt.format(d)
}

const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
export function relative(value: string | null | undefined): string {
  if (!value) return '—'
  const diff = (new Date(value).getTime() - Date.now()) / 1000
  const abs = Math.abs(diff)
  if (abs < 60) return 'just now'
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute')
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour')
  if (abs < 86400 * 7) return rtf.format(Math.round(diff / 86400), 'day')
  return date(value)
}

export function isoDate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function percentChange(current: string | number, previous: string | number): number | null {
  const c = Number(current)
  const p = Number(previous)
  if (!p) return null
  return ((c - p) / p) * 100
}

export const ROLE_LABEL: Record<string, string> = { owner: 'Owner', manager: 'Manager', staff: 'Staff' }

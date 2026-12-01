import clsx from 'clsx'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Search, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { count } from '../lib/format'
import { EmptyState, ErrorState, Input, Skeleton } from './ui'

export type Column<T> = {
  key: string
  header: ReactNode
  cell: (row: T) => ReactNode
  align?: 'left' | 'right'
  /** Ordering key sent to the API; enables a sortable header. */
  sort?: string
  className?: string
  /** Shown in the stacked mobile layout. The first column is always the title. */
  mobile?: boolean
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading,
  error,
  onRetry,
  onRowClick,
  rowHref,
  empty,
  ordering,
  onOrderingChange,
  caption,
}: {
  columns: Column<T>[]
  rows: T[] | undefined
  rowKey: (row: T) => string | number
  loading?: boolean
  error?: unknown
  onRetry?: () => void
  onRowClick?: (row: T) => void
  rowHref?: (row: T) => string
  empty?: ReactNode
  ordering?: string
  onOrderingChange?: (ordering: string) => void
  caption?: string
}) {
  if (error) return <ErrorState error={error} onRetry={onRetry} />
  if (!loading && rows && rows.length === 0) return <>{empty ?? <EmptyState title="Nothing here yet" />}</>

  const activeKey = ordering?.replace(/^-/, '')
  const desc = ordering?.startsWith('-')

  const header = (col: Column<T>) => {
    if (!col.sort || !onOrderingChange) return col.header
    const active = activeKey === col.sort
    const next = active && !desc ? `-${col.sort}` : col.sort
    return (
      <button
        className={clsx(
          'inline-flex items-center gap-1 rounded-sm hover:text-ink',
          col.align === 'right' && 'flex-row-reverse',
          active && 'text-ink',
        )}
        onClick={() => onOrderingChange(next)}
        aria-label={`Sort by ${typeof col.header === 'string' ? col.header : col.key}`}
      >
        {col.header}
        {active ? desc ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" /> : null}
      </button>
    )
  }

  const interactive = !!(onRowClick || rowHref)
  const activate = (row: T) => {
    if (onRowClick) onRowClick(row)
  }

  return (
    <>
      {/* Desktop / tablet table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full border-collapse text-left">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead>
            <tr className="border-b border-line">
              {columns.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  aria-sort={
                    col.sort && activeKey === col.sort ? (desc ? 'descending' : 'ascending') : undefined
                  }
                  className={clsx(
                    'sticky top-0 h-9 bg-surface px-4 text-xs font-medium whitespace-nowrap text-ink-3',
                    col.align === 'right' && 'text-right',
                    col.className,
                  )}
                >
                  {header(col)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading && !rows
              ? Array.from({ length: 8 }).map((_, i) => (
                  <tr key={i} className="border-b border-line last:border-0">
                    {columns.map((col) => (
                      <td key={col.key} className="h-11 px-4">
                        <Skeleton className={clsx('h-3.5', col.align === 'right' ? 'ml-auto w-12' : 'w-24')} />
                      </td>
                    ))}
                  </tr>
                ))
              : rows?.map((row) => (
                  <tr
                    key={rowKey(row)}
                    onClick={interactive ? () => activate(row) : undefined}
                    className={clsx(
                      'border-b border-line transition-colors duration-100 last:border-0',
                      interactive && 'cursor-pointer hover:bg-canvas',
                      loading && 'opacity-60',
                    )}
                  >
                    {columns.map((col, i) => (
                      <td
                        key={col.key}
                        className={clsx(
                          'h-11 px-4 py-2 text-base whitespace-nowrap',
                          col.align === 'right' && 'num text-right',
                          col.className,
                        )}
                      >
                        {i === 0 && rowHref ? (
                          <a
                            href={rowHref(row)}
                            onClick={(e) => {
                              e.preventDefault()
                              e.stopPropagation()
                              activate(row)
                            }}
                            className="font-medium text-ink hover:text-accent focus-visible:text-accent"
                          >
                            {col.cell(row)}
                          </a>
                        ) : (
                          col.cell(row)
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
          </tbody>
        </table>
      </div>

      {/* Mobile stacked rows */}
      <ul className="divide-y divide-line md:hidden">
        {loading && !rows
          ? Array.from({ length: 6 }).map((_, i) => (
              <li key={i} className="space-y-2 px-4 py-3">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-24" />
              </li>
            ))
          : rows?.map((row) => {
              const [first, ...rest] = columns
              const extras = rest.filter((c) => c.mobile)
              return (
                <li key={rowKey(row)}>
                  <button
                    type="button"
                    disabled={!interactive}
                    onClick={() => activate(row)}
                    className="flex w-full flex-col gap-1.5 px-4 py-3 text-left active:bg-canvas disabled:cursor-default"
                  >
                    <span className="font-medium text-ink">{first?.cell(row)}</span>
                    {extras.length > 0 && (
                      <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-2">
                        {extras.map((c) => (
                          <span key={c.key} className="inline-flex items-center gap-1.5">
                            {typeof c.header === 'string' && c.align === 'right' && (
                              <span className="text-ink-3">{c.header}</span>
                            )}
                            <span className={clsx(c.align === 'right' && 'num')}>{c.cell(row)}</span>
                          </span>
                        ))}
                      </span>
                    )}
                  </button>
                </li>
              )
            })}
      </ul>
    </>
  )
}

export function Pagination({
  page,
  totalPages,
  count: total,
  pageSize,
  onPage,
}: {
  page: number
  totalPages: number
  count: number
  pageSize: number
  onPage: (page: number) => void
}) {
  if (total === 0) return null
  const from = (page - 1) * pageSize + 1
  const to = Math.min(page * pageSize, total)
  return (
    <nav
      aria-label="Pagination"
      className="flex items-center justify-between gap-3 border-t border-line px-4 py-2.5 text-sm text-ink-2"
    >
      <span className="num">
        {count(from)}–{count(to)} of {count(total)}
      </span>
      <div className="flex items-center gap-1">
        <button
          className="inline-flex size-8 items-center justify-center rounded-md border border-line-strong bg-surface text-ink hover:bg-hover disabled:text-ink-3 disabled:hover:bg-surface"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
          aria-label="Previous page"
        >
          <ChevronLeft className="size-4" />
        </button>
        <span className="num px-2">
          {page} / {totalPages}
        </span>
        <button
          className="inline-flex size-8 items-center justify-center rounded-md border border-line-strong bg-surface text-ink hover:bg-hover disabled:text-ink-3 disabled:hover:bg-surface"
          disabled={page >= totalPages}
          onClick={() => onPage(page + 1)}
          aria-label="Next page"
        >
          <ChevronRight className="size-4" />
        </button>
      </div>
    </nav>
  )
}

export function SearchInput({
  value,
  onChange,
  placeholder,
  label,
}: {
  value: string
  onChange: (v: string) => void
  placeholder: string
  label: string
}) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  useEffect(() => {
    if (draft === value) return
    const t = window.setTimeout(() => onChange(draft), 250)
    return () => window.clearTimeout(t)
  }, [draft, value, onChange])
  return (
    <div className="relative w-full sm:w-72">
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
      <Input
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        className="pr-8 pl-8 [&::-webkit-search-cancel-button]:hidden"
      />
      {draft && (
        <button
          className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-ink-3 hover:text-ink"
          onClick={() => setDraft('')}
          aria-label="Clear search"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  )
}

/** Read/write list state (search, filters, page, ordering) in the URL. */
export function useListParams(defaults: Record<string, string> = {}) {
  const [params, setParams] = useSearchParams()
  const get = (key: string) => params.get(key) ?? defaults[key] ?? ''
  const set = (patch: Record<string, string | number | null>, resetPage = true) => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        for (const [k, v] of Object.entries(patch)) {
          if (v === null || v === '' || v === defaults[k]) next.delete(k)
          else next.set(k, String(v))
        }
        if (resetPage && !('page' in patch)) next.delete('page')
        return next
      },
      { replace: true },
    )
  }
  return { get, set, page: Number(params.get('page') ?? '1') || 1 }
}

export function Toolbar({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 border-b border-line px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center">
      {children}
    </div>
  )
}

/** Segmented filter for a handful of statuses. */
export function Segmented<V extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: V
  onChange: (v: V) => void
  options: { value: V; label: string; count?: number }[]
  label: string
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex max-w-full overflow-x-auto rounded-md border border-line-strong bg-canvas p-0.5"
    >
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={clsx(
            'h-7 rounded-[5px] px-2.5 text-sm font-medium whitespace-nowrap transition-colors duration-100',
            value === o.value ? 'bg-surface text-ink shadow-panel' : 'text-ink-2 hover:text-ink',
          )}
        >
          {o.label}
          {o.count !== undefined && <span className="num ml-1.5 text-ink-3">{o.count}</span>}
        </button>
      ))}
    </div>
  )
}

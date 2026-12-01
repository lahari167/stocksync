import clsx from 'clsx'
import { Search } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { count, money } from '../lib/format'
import { useProductSearch } from '../lib/queries'
import type { Product } from '../lib/types'
import { Input } from './ui'

/** Searchable product combobox. Shows price or cost and availability. */
export function ProductPicker({
  onPick,
  excludeIds = [],
  show = 'price',
  label = 'Add product',
}: {
  onPick: (p: Product) => void
  excludeIds?: number[]
  show?: 'price' | 'cost'
  label?: string
}) {
  const [term, setTerm] = useState('')
  const [debounced, setDebounced] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const listId = useId()
  const wrap = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(term), 200)
    return () => window.clearTimeout(t)
  }, [term])

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  const query = useProductSearch(debounced, open)
  const results = (query.data?.results ?? []).filter((p) => !excludeIds.includes(p.id))

  const pick = (p: Product) => {
    onPick(p)
    setTerm('')
    setOpen(false)
    setActive(0)
  }

  return (
    <div ref={wrap} className="relative">
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
      <Input
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        placeholder="Search products by name, SKU or barcode"
        className="pl-8"
        value={term}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setTerm(e.target.value)
          setOpen(true)
          setActive(0)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setActive((a) => Math.min(a + 1, results.length - 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActive((a) => Math.max(a - 1, 0))
          } else if (e.key === 'Enter') {
            e.preventDefault()
            const p = results[active]
            if (p) pick(p)
          } else if (e.key === 'Escape') setOpen(false)
        }}
      />
      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-md border border-line bg-surface py-1 shadow-float"
        >
          {query.isLoading ? (
            <li className="px-3 py-2 text-sm text-ink-3">Searching…</li>
          ) : results.length === 0 ? (
            <li className="px-3 py-2 text-sm text-ink-3">No matching products</li>
          ) : (
            results.map((p, i) => (
              <li
                key={p.id}
                role="option"
                aria-selected={i === active}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => {
                  e.preventDefault()
                  pick(p)
                }}
                className={clsx('flex cursor-pointer items-center gap-3 px-3 py-2', i === active && 'bg-canvas')}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{p.name}</span>
                  <span className="text-xs text-ink-3">{p.sku}</span>
                </span>
                <span className="num text-right text-sm">
                  <span className="block">{money(show === 'price' ? p.unit_price : p.unit_cost)}</span>
                  <span className={clsx('text-xs', p.available <= 0 ? 'text-danger' : 'text-ink-3')}>
                    {count(p.available)} available
                  </span>
                </span>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  )
}

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ProductPicker } from '../../components/ProductPicker'
import { useToast } from '../../components/overlay'
import { Alert, Button, EmptyState, Field, Input, PageHeader, Panel, Textarea } from '../../components/ui'
import { api, ApiError, newIdempotencyKey } from '../../lib/api'
import { count, money } from '../../lib/format'
import { invalidateStock } from '../../lib/queries'
import type { Order, Product } from '../../lib/types'
import { BackLink } from '../products/ProductDetail'

type Line = { product: Product; quantity: string; unit_price: string }
type Shortage = { product_id: number; sku: string; requested: number; available: number }

function cents(v: string | number): number {
  return Math.round(Number(v) * 100)
}

export default function OrderCreate() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const toast = useToast()
  const [customer, setCustomer] = useState({ customer_name: '', customer_email: '', customer_phone: '', shipping_address: '' })
  const [lines, setLines] = useState<Line[]>([])
  const [taxRate, setTaxRate] = useState('0')
  const [notes, setNotes] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState('')
  const [shortages, setShortages] = useState<Shortage[]>([])
  // One key per draft order: a double click or a retry after a timeout
  // replays the first response instead of creating a second order.
  const [idempotencyKey, setIdempotencyKey] = useState(newIdempotencyKey)

  const subtotalCents = lines.reduce((s, l) => s + cents(l.unit_price || 0) * (Number.parseInt(l.quantity, 10) || 0), 0)
  const taxCents = Math.round((subtotalCents * (Number(taxRate) || 0)) / 100)

  const save = useMutation({
    mutationFn: () =>
      api<Order>('/orders', {
        idempotencyKey,
        body: {
          ...customer,
          notes,
          tax_rate: taxRate || '0',
          items: lines.map((l) => ({ product_id: l.product.id, quantity: Number.parseInt(l.quantity, 10), unit_price: l.unit_price })),
        },
      }),
    onSuccess: (o) => {
      invalidateStock(qc)
      toast.success(`${o.reference} created and stock reserved`)
      navigate(`/app/orders/${o.id}`)
    },
    onError: (e) => {
      setIdempotencyKey(newIdempotencyKey())
      if (e instanceof ApiError) {
        const fields = e.fieldErrors()
        setErrors(fields)
        const s = (e.details as { shortages?: Shortage[] } | null)?.shortages ?? []
        setShortages(s)
        setFormError(Object.keys(fields).length ? 'Check the highlighted fields.' : e.message)
      } else setFormError('Could not create the order. Try again.')
    },
  })

  const updateLine = (i: number, patch: Partial<Line>) => {
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)))
    setIdempotencyKey(newIdempotencyKey())
  }

  const linesValid = lines.length > 0 && lines.every((l) => (Number.parseInt(l.quantity, 10) || 0) > 0 && l.unit_price !== '' && Number(l.unit_price) >= 0)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setErrors({})
    setFormError('')
    setShortages([])
    save.mutate()
  }

  return (
    <form onSubmit={submit} noValidate>
      <PageHeader
        back={<BackLink to="/app/orders" label="Orders" />}
        title="New order"
        description="Stock is reserved when you create the order and released if it’s cancelled."
        actions={
          <>
            <Button variant="ghost" onClick={() => navigate('/app/orders')}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={save.isPending} disabled={!linesValid || !customer.customer_name.trim()}>
              Create order
            </Button>
          </>
        }
      />
      {formError && (
        <div className="mb-4">
          <Alert>{formError}</Alert>
        </div>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Panel title="Items">
          <div className="border-b border-line p-4">
            <ProductPicker excludeIds={lines.map((l) => l.product.id)} onPick={(p) => setLines((ls) => [...ls, { product: p, quantity: '1', unit_price: p.unit_price }])} />
          </div>
          {lines.length === 0 ? (
            <EmptyState title="No items yet" description="Search for a product above to add it to the order." />
          ) : (
            <ul className="divide-y divide-line">
              {lines.map((l, i) => {
                const qty = Number.parseInt(l.quantity, 10) || 0
                const short = shortages.find((s) => s.product_id === l.product.id)
                const over = qty > l.product.available
                return (
                  <li key={l.product.id} className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-2 px-4 py-3 sm:grid-cols-[1fr_88px_112px_96px_32px] sm:items-center">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{l.product.name}</p>
                      <p className={over || short ? 'text-xs text-danger' : 'text-xs text-ink-3'}>
                        {l.product.sku} · {count(short ? short.available : l.product.available)} available
                        {(over || short) && ' — not enough stock'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}
                      className="row-start-1 rounded-md p-1.5 text-ink-3 hover:bg-hover hover:text-danger sm:col-start-5"
                      aria-label={`Remove ${l.product.name}`}
                    >
                      <Trash2 className="size-4" />
                    </button>
                    <Input
                      aria-label={`Quantity for ${l.product.name}`}
                      type="number"
                      min={1}
                      inputMode="numeric"
                      value={l.quantity}
                      aria-invalid={over || !!short || undefined}
                      onChange={(e) => updateLine(i, { quantity: e.target.value })}
                      className="num text-right sm:col-start-2 sm:row-start-1"
                    />
                    <Input
                      aria-label={`Unit price for ${l.product.name}`}
                      type="number"
                      min={0}
                      step="0.01"
                      inputMode="decimal"
                      value={l.unit_price}
                      onChange={(e) => updateLine(i, { unit_price: e.target.value })}
                      className="num text-right sm:col-start-3 sm:row-start-1"
                    />
                    <p className="num col-span-2 text-right font-medium sm:col-span-1 sm:col-start-4 sm:row-start-1">
                      {money((cents(l.unit_price || 0) * qty) / 100)}
                    </p>
                  </li>
                )
              })}
            </ul>
          )}
          {lines.length > 0 && (
            <dl className="num space-y-1.5 border-t border-line px-4 py-3 text-sm">
              <div className="flex justify-between">
                <dt className="text-ink-2">Subtotal</dt>
                <dd>{money(subtotalCents / 100)}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-2 text-ink-2">
                  Tax
                  <Input
                    aria-label="Tax rate percent"
                    type="number"
                    min={0}
                    max={100}
                    step="0.01"
                    value={taxRate}
                    onChange={(e) => setTaxRate(e.target.value)}
                    className="num h-7! w-20! text-right"
                  />
                  %
                </dt>
                <dd>{money(taxCents / 100)}</dd>
              </div>
              <div className="flex justify-between border-t border-line pt-2 text-base font-semibold">
                <dt>Total</dt>
                <dd>{money((subtotalCents + taxCents) / 100)}</dd>
              </div>
            </dl>
          )}
        </Panel>

        <Panel title="Customer">
          <div className="space-y-4 p-4">
            <Field label="Name" required error={errors.customer_name}>
              {(p) => <Input {...p} autoComplete="off" value={customer.customer_name} onChange={(e) => setCustomer((c) => ({ ...c, customer_name: e.target.value }))} />}
            </Field>
            <Field label="Email" error={errors.customer_email}>
              {(p) => <Input {...p} type="email" value={customer.customer_email} onChange={(e) => setCustomer((c) => ({ ...c, customer_email: e.target.value }))} />}
            </Field>
            <Field label="Phone" error={errors.customer_phone}>
              {(p) => <Input {...p} type="tel" value={customer.customer_phone} onChange={(e) => setCustomer((c) => ({ ...c, customer_phone: e.target.value }))} />}
            </Field>
            <Field label="Shipping address" error={errors.shipping_address}>
              {(p) => <Textarea {...p} rows={3} value={customer.shipping_address} onChange={(e) => setCustomer((c) => ({ ...c, shipping_address: e.target.value }))} />}
            </Field>
            <Field label="Internal notes" error={errors.notes}>
              {(p) => <Textarea {...p} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />}
            </Field>
          </div>
        </Panel>
      </div>
    </form>
  )
}

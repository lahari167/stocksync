import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ProductPicker } from '../../components/ProductPicker'
import { useToast } from '../../components/overlay'
import { Alert, Button, EmptyState, Field, Input, LinkButton, PageHeader, Panel, Select, Textarea } from '../../components/ui'
import { api, ApiError, newIdempotencyKey } from '../../lib/api'
import { count, money } from '../../lib/format'
import { keys, useActiveSuppliers } from '../../lib/queries'
import type { Product, PurchaseOrder } from '../../lib/types'
import { BackLink } from '../products/ProductDetail'

type Line = { product: Product; quantity: string; unit_cost: string }

export default function POCreate() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const qc = useQueryClient()
  const toast = useToast()
  const suppliers = useActiveSuppliers()
  const [supplierId, setSupplierId] = useState(params.get('supplier') ?? '')
  const [expected, setExpected] = useState('')
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<Line[]>([])
  const [error, setError] = useState('')
  const [key, setKey] = useState(newIdempotencyKey)

  const totalCents = lines.reduce((s, l) => s + Math.round(Number(l.unit_cost || 0) * 100) * (Number.parseInt(l.quantity, 10) || 0), 0)
  const valid = !!supplierId && lines.length > 0 && lines.every((l) => (Number.parseInt(l.quantity, 10) || 0) > 0 && l.unit_cost !== '')

  const save = useMutation({
    mutationFn: (sendNow: boolean) =>
      api<PurchaseOrder>('/purchase-orders', {
        idempotencyKey: key,
        body: {
          supplier_id: Number(supplierId),
          expected_date: expected || null,
          notes,
          items: lines.map((l) => ({ product_id: l.product.id, quantity_ordered: Number.parseInt(l.quantity, 10), unit_cost: l.unit_cost })),
        },
      }).then((po) => (sendNow ? api<PurchaseOrder>(`/purchase-orders/${po.id}/mark-ordered`, { method: 'POST' }) : po)),
    onSuccess: (po) => {
      void qc.invalidateQueries({ queryKey: keys.purchaseOrders })
      void qc.invalidateQueries({ queryKey: keys.suppliers })
      toast.success(po.status === 'ordered' ? `${po.reference} placed with ${po.supplier_name}` : `${po.reference} saved as draft`)
      navigate(`/app/purchase-orders/${po.id}`)
    },
    onError: (e) => {
      setKey(newIdempotencyKey())
      setError(e instanceof ApiError ? e.message : 'Could not create the purchase order.')
    },
  })

  const update = (i: number, patch: Partial<Line>) => {
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)))
    setKey(newIdempotencyKey())
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setError('')
    save.mutate(true)
  }

  return (
    <form onSubmit={submit} noValidate>
      <PageHeader
        back={<BackLink to="/app/purchase-orders" label="Purchase orders" />}
        title="New purchase order"
        description="Stock is added when you receive the goods, not when you place the order."
        actions={
          <>
            <Button disabled={!valid} loading={save.isPending && save.variables === false} onClick={() => { setError(''); save.mutate(false) }}>
              Save as draft
            </Button>
            <Button type="submit" variant="primary" disabled={!valid} loading={save.isPending && save.variables === true}>
              Place order
            </Button>
          </>
        }
      />
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Panel title="Items">
          <div className="border-b border-line p-4">
            <ProductPicker
              show="cost"
              excludeIds={lines.map((l) => l.product.id)}
              onPick={(p) => {
                const link = p.suppliers.find((s) => String(s.supplier_id) === supplierId)
                const qty = Math.max(p.low_stock_threshold * 2 - p.available, p.low_stock_threshold, 1)
                setLines((ls) => [...ls, { product: p, quantity: String(qty), unit_cost: link?.unit_cost ?? p.unit_cost }])
              }}
            />
          </div>
          {lines.length === 0 ? (
            <EmptyState title="No items yet" description="Search for the products you’re ordering. Quantities are suggested from low-stock thresholds." />
          ) : (
            <ul className="divide-y divide-line">
              {lines.map((l, i) => (
                <li key={l.product.id} className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-2 px-4 py-3 sm:grid-cols-[1fr_88px_112px_96px_32px] sm:items-center">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{l.product.name}</p>
                    <p className="text-xs text-ink-3">{l.product.sku} · {count(l.product.available)} available now</p>
                  </div>
                  <button type="button" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} className="row-start-1 rounded-md p-1.5 text-ink-3 hover:bg-hover hover:text-danger sm:col-start-5" aria-label={`Remove ${l.product.name}`}>
                    <Trash2 className="size-4" />
                  </button>
                  <Input aria-label={`Quantity for ${l.product.name}`} type="number" min={1} inputMode="numeric" value={l.quantity} onChange={(e) => update(i, { quantity: e.target.value })} className="num text-right sm:col-start-2 sm:row-start-1" />
                  <Input aria-label={`Unit cost for ${l.product.name}`} type="number" min={0} step="0.01" inputMode="decimal" value={l.unit_cost} onChange={(e) => update(i, { unit_cost: e.target.value })} className="num text-right sm:col-start-3 sm:row-start-1" />
                  <p className="num col-span-2 text-right font-medium sm:col-span-1 sm:col-start-4 sm:row-start-1">
                    {money((Math.round(Number(l.unit_cost || 0) * 100) * (Number.parseInt(l.quantity, 10) || 0)) / 100)}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {lines.length > 0 && (
            <div className="num flex justify-between border-t border-line px-4 py-3 text-base font-semibold">
              <span>Total cost</span>
              <span>{money(totalCents / 100)}</span>
            </div>
          )}
        </Panel>
        <Panel title="Order details">
          <div className="space-y-4 p-4">
            <Field label="Supplier" required>
              {(p) => (
                <Select {...p} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                  <option value="" disabled>Choose a supplier</option>
                  {suppliers.data?.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </Select>
              )}
            </Field>
            {suppliers.data?.length === 0 && (
              <p className="text-sm text-ink-2">
                No active suppliers. <LinkButton to="/app/suppliers/new" size="sm" variant="ghost">Add one</LinkButton>
              </p>
            )}
            <Field label="Expected delivery">
              {(p) => <Input {...p} type="date" value={expected} onChange={(e) => setExpected(e.target.value)} />}
            </Field>
            <Field label="Notes">
              {(p) => <Textarea {...p} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />}
            </Field>
          </div>
        </Panel>
      </div>
    </form>
  )
}

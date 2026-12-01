import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useToast } from '../../components/overlay'
import { Alert, Button, ErrorState, Field, Input, PageHeader, Panel, Select, Spinner, Textarea } from '../../components/ui'
import { api, ApiError } from '../../lib/api'
import { useUser } from '../../lib/auth'
import { money } from '../../lib/format'
import { invalidateStock, keys, useActiveSuppliers, useCategories } from '../../lib/queries'
import type { Category, Product } from '../../lib/types'
import { BackLink } from './ProductDetail'

type FormState = {
  name: string
  sku: string
  barcode: string
  category: string
  unit_price: string
  unit_cost: string
  low_stock_threshold: string
  initial_quantity: string
  description: string
  supplier_ids: number[]
}

export default function ProductForm() {
  const { id } = useParams()
  const editing = !!id
  const user = useUser()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const toast = useToast()
  const categories = useCategories()
  const suppliers = useActiveSuppliers()
  const existing = useQuery({ queryKey: keys.product(id ?? ''), queryFn: () => api<Product>(`/products/${id}`), enabled: editing })

  const [form, setForm] = useState<FormState>({
    name: '',
    sku: '',
    barcode: '',
    category: '',
    unit_price: '',
    unit_cost: '',
    low_stock_threshold: String(user.organization.default_low_stock_threshold),
    initial_quantity: '0',
    description: '',
    supplier_ids: [],
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState('')
  const [newCategory, setNewCategory] = useState('')

  useEffect(() => {
    const p = existing.data
    if (!p) return
    setForm({
      name: p.name,
      sku: p.sku,
      barcode: p.barcode,
      category: p.category ? String(p.category) : '',
      unit_price: p.unit_price,
      unit_cost: p.unit_cost,
      low_stock_threshold: String(p.low_stock_threshold),
      initial_quantity: '0',
      description: p.description,
      supplier_ids: p.suppliers.map((s) => s.supplier_id),
    })
  }, [existing.data])

  const createCategory = useMutation({
    mutationFn: (name: string) => api<Category>('/categories', { body: { name } }),
    onSuccess: (c) => {
      void qc.invalidateQueries({ queryKey: keys.categories })
      setForm((f) => ({ ...f, category: String(c.id) }))
      setNewCategory('')
    },
    onError: (e) => toast.error(e instanceof ApiError ? (e.fieldErrors().name ?? e.message) : 'Could not add category'),
  })

  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {
        name: form.name,
        sku: form.sku,
        barcode: form.barcode,
        category: form.category ? Number(form.category) : null,
        unit_price: form.unit_price,
        unit_cost: form.unit_cost,
        low_stock_threshold: Number(form.low_stock_threshold),
        description: form.description,
        supplier_ids: form.supplier_ids,
      }
      if (!editing) body.initial_quantity = Number(form.initial_quantity) || 0
      return editing
        ? api<Product>(`/products/${id}`, { method: 'PATCH', body })
        : api<Product>('/products', { body })
    },
    onSuccess: (p) => {
      qc.setQueryData(keys.product(p.id), p)
      invalidateStock(qc)
      toast.success(editing ? 'Product saved' : 'Product created')
      navigate(`/app/products/${p.id}`)
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        const fields = e.fieldErrors()
        setErrors(fields)
        setFormError(Object.keys(fields).length ? 'Check the highlighted fields.' : e.message)
      } else setFormError('Could not save the product.')
    },
  })

  if (editing && existing.isError) return <ErrorState error={existing.error} onRetry={() => void existing.refetch()} />
  if (editing && !existing.data) return <Spinner />

  const set = (k: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }))

  const price = Number(form.unit_price)
  const cost = Number(form.unit_cost)
  const margin = price > 0 && form.unit_cost !== '' ? ((price - cost) / price) * 100 : null

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setErrors({})
    setFormError('')
    save.mutate()
  }

  return (
    <form onSubmit={submit} noValidate>
      <PageHeader
        back={<BackLink to={editing ? `/app/products/${id}` : '/app/products'} label={editing ? existing.data!.name : 'Products'} />}
        title={editing ? 'Edit product' : 'Add product'}
        actions={
          <>
            <Button variant="ghost" onClick={() => navigate(-1)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={save.isPending}>
              {editing ? 'Save changes' : 'Create product'}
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
        <div className="space-y-5">
          <Panel title="Product">
            <div className="grid gap-4 p-4 sm:grid-cols-2">
              <Field label="Name" required error={errors.name} className="sm:col-span-2">
                {(p) => <Input {...p} value={form.name} onChange={set('name')} />}
              </Field>
              <Field label="SKU" required error={errors.sku} hint="Unique in your catalog. Stored in upper case.">
                {(p) => <Input {...p} value={form.sku} onChange={set('sku')} className="uppercase" />}
              </Field>
              <Field label="Barcode" error={errors.barcode} hint="UPC, EAN or your own code.">
                {(p) => <Input {...p} inputMode="numeric" value={form.barcode} onChange={set('barcode')} />}
              </Field>
              <Field label="Description" error={errors.description} className="sm:col-span-2">
                {(p) => <Textarea {...p} rows={4} value={form.description} onChange={set('description')} />}
              </Field>
            </div>
          </Panel>
          <Panel title="Pricing">
            <div className="grid gap-4 p-4 sm:grid-cols-3">
              <Field label={`Price (${user.organization.currency})`} required error={errors.unit_price}>
                {(p) => <Input {...p} type="number" min={0} step="0.01" inputMode="decimal" value={form.unit_price} onChange={set('unit_price')} />}
              </Field>
              <Field label={`Unit cost (${user.organization.currency})`} required error={errors.unit_cost} hint="Used for profit and stock value.">
                {(p) => <Input {...p} type="number" min={0} step="0.01" inputMode="decimal" value={form.unit_cost} onChange={set('unit_cost')} />}
              </Field>
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-medium">Margin</span>
                <p className="num flex h-9 items-center text-base">
                  {margin === null ? <span className="text-ink-3">—</span> : (
                    <>
                      <span className={margin < 0 ? 'text-danger' : 'text-ink'}>{margin.toFixed(1)}%</span>
                      <span className="ml-2 text-sm text-ink-3">{money(price - cost)} per unit</span>
                    </>
                  )}
                </p>
              </div>
            </div>
          </Panel>
        </div>

        <div className="space-y-5">
          <Panel title="Inventory">
            <div className="space-y-4 p-4">
              <Field label="Category" error={errors.category}>
                {(p) => (
                  <Select {...p} value={form.category} onChange={set('category')}>
                    <option value="">No category</option>
                    {categories.data?.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <div className="flex gap-2">
                <Input
                  aria-label="New category name"
                  placeholder="New category"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      if (newCategory.trim()) createCategory.mutate(newCategory.trim())
                    }
                  }}
                />
                <Button size="md" disabled={!newCategory.trim()} loading={createCategory.isPending} onClick={() => createCategory.mutate(newCategory.trim())}>
                  Add
                </Button>
              </div>
              <Field label="Low-stock threshold" error={errors.low_stock_threshold} hint="Warn when available stock reaches this.">
                {(p) => <Input {...p} type="number" min={0} inputMode="numeric" value={form.low_stock_threshold} onChange={set('low_stock_threshold')} />}
              </Field>
              {!editing && (
                <Field label="Opening stock" error={errors.initial_quantity} hint="Recorded in the stock history as opening stock.">
                  {(p) => <Input {...p} type="number" min={0} inputMode="numeric" value={form.initial_quantity} onChange={set('initial_quantity')} />}
                </Field>
              )}
              {editing && <p className="text-sm text-ink-3">To change quantities, use Adjust stock on the product page.</p>}
            </div>
          </Panel>
          <Panel title="Suppliers">
            <div className="p-4">
              {suppliers.data?.length ? (
                <fieldset className="space-y-2">
                  <legend className="sr-only">Suppliers for this product</legend>
                  {suppliers.data.map((s) => (
                    <label key={s.id} className="flex items-center gap-2.5 text-base">
                      <input
                        type="checkbox"
                        className="size-4 accent-accent"
                        checked={form.supplier_ids.includes(s.id)}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            supplier_ids: e.target.checked ? [...f.supplier_ids, s.id] : f.supplier_ids.filter((x) => x !== s.id),
                          }))
                        }
                      />
                      {s.name}
                    </label>
                  ))}
                </fieldset>
              ) : (
                <p className="text-sm text-ink-3">No active suppliers yet.</p>
              )}
              {errors.supplier_ids && <p className="mt-2 text-sm text-danger">{errors.supplier_ids}</p>}
            </div>
          </Panel>
        </div>
      </div>
    </form>
  )
}

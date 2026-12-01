import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useToast } from '../../components/overlay'
import { Alert, Button, ErrorState, Field, Input, PageHeader, Panel, Spinner, Textarea } from '../../components/ui'
import { api, ApiError } from '../../lib/api'
import { keys } from '../../lib/queries'
import type { Supplier } from '../../lib/types'
import { BackLink } from '../products/ProductDetail'

const EMPTY = { name: '', contact_name: '', email: '', phone: '', website: '', address: '', lead_time_days: '7', notes: '', is_active: true }

export default function SupplierForm() {
  const { id } = useParams()
  const editing = !!id
  const navigate = useNavigate()
  const qc = useQueryClient()
  const toast = useToast()
  const existing = useQuery({ queryKey: [...keys.suppliers, 'detail', id], queryFn: () => api<Supplier>(`/suppliers/${id}`), enabled: editing })
  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState('')

  useEffect(() => {
    const s = existing.data
    if (s) setForm({ ...s, lead_time_days: String(s.lead_time_days) })
  }, [existing.data])

  const save = useMutation({
    mutationFn: () => {
      const body = { ...form, lead_time_days: Number(form.lead_time_days) || 0 }
      return editing ? api<Supplier>(`/suppliers/${id}`, { method: 'PATCH', body }) : api<Supplier>('/suppliers', { body })
    },
    onSuccess: (s) => {
      void qc.invalidateQueries({ queryKey: keys.suppliers })
      toast.success(editing ? 'Supplier saved' : 'Supplier added')
      navigate(`/app/suppliers/${s.id}`)
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        const f = e.fieldErrors()
        setErrors(f)
        setFormError(Object.keys(f).length ? 'Check the highlighted fields.' : e.message)
      } else setFormError('Could not save the supplier.')
    },
  })

  if (editing && existing.isError) return <ErrorState error={existing.error} onRetry={() => void existing.refetch()} />
  if (editing && !existing.data) return <Spinner />

  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    setErrors({})
    setFormError('')
    save.mutate()
  }

  return (
    <form onSubmit={submit} noValidate className="max-w-3xl">
      <PageHeader
        back={<BackLink to={editing ? `/app/suppliers/${id}` : '/app/suppliers'} label={editing ? existing.data!.name : 'Suppliers'} />}
        title={editing ? 'Edit supplier' : 'Add supplier'}
        actions={
          <>
            <Button variant="ghost" onClick={() => navigate(-1)}>Cancel</Button>
            <Button type="submit" variant="primary" loading={save.isPending} disabled={!form.name.trim()}>
              {editing ? 'Save changes' : 'Add supplier'}
            </Button>
          </>
        }
      />
      {formError && <div className="mb-4"><Alert>{formError}</Alert></div>}
      <Panel>
        <div className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
          <Field label="Supplier name" required error={errors.name} className="sm:col-span-2">
            {(p) => <Input {...p} value={form.name} onChange={set('name')} />}
          </Field>
          <Field label="Contact person" error={errors.contact_name}>
            {(p) => <Input {...p} value={form.contact_name} onChange={set('contact_name')} />}
          </Field>
          <Field label="Lead time (days)" error={errors.lead_time_days} hint="Typical days from order to delivery.">
            {(p) => <Input {...p} type="number" min={0} inputMode="numeric" value={form.lead_time_days} onChange={set('lead_time_days')} />}
          </Field>
          <Field label="Email" error={errors.email}>
            {(p) => <Input {...p} type="email" value={form.email} onChange={set('email')} />}
          </Field>
          <Field label="Phone" error={errors.phone}>
            {(p) => <Input {...p} type="tel" value={form.phone} onChange={set('phone')} />}
          </Field>
          <Field label="Website" error={errors.website} className="sm:col-span-2">
            {(p) => <Input {...p} type="url" placeholder="https://" value={form.website} onChange={set('website')} />}
          </Field>
          <Field label="Address" error={errors.address} className="sm:col-span-2">
            {(p) => <Textarea {...p} rows={2} value={form.address} onChange={set('address')} />}
          </Field>
          <Field label="Notes" error={errors.notes} className="sm:col-span-2">
            {(p) => <Textarea {...p} rows={3} value={form.notes} onChange={set('notes')} />}
          </Field>
          {editing && (
            <label className="flex items-center gap-2 text-base sm:col-span-2">
              <input type="checkbox" className="size-4 accent-accent" checked={form.is_active} onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.checked }))} />
              Active supplier
              <span className="text-sm text-ink-3">Inactive suppliers are hidden when creating purchase orders.</span>
            </label>
          )}
        </div>
      </Panel>
    </form>
  )
}

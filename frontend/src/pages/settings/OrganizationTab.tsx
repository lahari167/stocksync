import { useMutation } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useToast } from '../../components/overlay'
import { Alert, Button, Field, Input, Panel, Textarea } from '../../components/ui'
import { api, ApiError } from '../../lib/api'
import { useAuth, useUser } from '../../lib/auth'
import type { Organization } from '../../lib/types'

export function OrganizationTab() {
  const auth = useAuth()
  const org = useUser().organization
  const toast = useToast()
  const editable = auth.can('owner')
  const [form, setForm] = useState({ ...org, default_low_stock_threshold: String(org.default_low_stock_threshold) })
  const [errors, setErrors] = useState<Record<string, string>>({})

  const save = useMutation({
    mutationFn: () =>
      api<Organization>('/organization', {
        method: 'PATCH',
        body: {
          name: form.name,
          currency: form.currency,
          timezone: form.timezone,
          email: form.email,
          phone: form.phone,
          address: form.address,
          tax_id: form.tax_id,
          default_low_stock_threshold: Number(form.default_low_stock_threshold) || 0,
        },
      }),
    onSuccess: (o) => {
      auth.updateOrganization(o)
      setErrors({})
      toast.success('Organization settings saved')
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        setErrors(e.fieldErrors())
        toast.error(e.message)
      }
    },
  })

  const field = (key: 'name' | 'currency' | 'timezone' | 'email' | 'phone' | 'tax_id' | 'default_low_stock_threshold', label: string, type = 'text', hint?: string) => (
    <Field label={label} error={errors[key]} hint={hint}>
      {(p) => <Input {...p} type={type} disabled={!editable} value={form[key]} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} />}
    </Field>
  )

  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        save.mutate()
      }}
    >
      {!editable && <div className="mb-4"><Alert tone="warning">Only an owner can change organization settings.</Alert></div>}
      <Panel title="Business">
        <div className="grid gap-4 p-4 sm:grid-cols-2">
          {field('name', 'Business name')}
          {field('tax_id', 'Tax ID', 'text', 'Printed on invoices.')}
          {field('email', 'Business email', 'email')}
          {field('phone', 'Phone', 'tel')}
          <Field label="Address" error={errors.address} className="sm:col-span-2">
            {(p) => <Textarea {...p} rows={3} disabled={!editable} value={form.address} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} />}
          </Field>
          {field('currency', 'Currency', 'text', 'Three-letter ISO code. Changes display only, not stored amounts.')}
          {field('timezone', 'Time zone', 'text', 'IANA name, e.g. America/New_York. Used for report dates.')}
          {field('default_low_stock_threshold', 'Default low-stock threshold', 'number')}
        </div>
        {editable && (
          <div className="flex justify-end border-t border-line px-4 py-3">
            <Button type="submit" variant="primary" loading={save.isPending}>Save changes</Button>
          </div>
        )}
      </Panel>
    </form>
  )
}

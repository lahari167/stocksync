import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { UserPlus } from 'lucide-react'
import { useState } from 'react'
import { Dialog, useToast } from '../../components/overlay'
import { Alert, Badge, Button, ErrorState, Field, Input, Panel, Select, Spinner } from '../../components/ui'
import { api, ApiError } from '../../lib/api'
import { useAuth, useUser } from '../../lib/auth'
import { relative, ROLE_LABEL } from '../../lib/format'
import { keys } from '../../lib/queries'
import type { Member, Role } from '../../lib/types'

const EMPTY = { full_name: '', email: '', role: 'staff' as Role, password: '' }

export function TeamTab() {
  const auth = useAuth()
  const me = useUser()
  const qc = useQueryClient()
  const toast = useToast()
  const isOwner = auth.can('owner') && !me.organization.is_demo
  const members = useQuery({ queryKey: keys.members, queryFn: () => api<Member[]>('/members') })
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState('')

  const refresh = () => void qc.invalidateQueries({ queryKey: keys.members })

  const create = useMutation({
    mutationFn: () => api<Member>('/members', { body: form }),
    onSuccess: (m) => {
      refresh()
      setAdding(false)
      setForm(EMPTY)
      toast.success(`${m.full_name} added. Share their temporary password securely.`)
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        const f = e.fieldErrors()
        setErrors(f)
        setFormError(f.non_field_errors ?? (Object.keys(f).length ? '' : e.message))
      }
    },
  })

  const update = useMutation({
    mutationFn: ({ id, ...body }: { id: number; role?: Role; is_active?: boolean }) => api<Member>(`/members/${id}`, { method: 'PATCH', body }),
    onSuccess: (m) => {
      refresh()
      toast.success(`${m.full_name} updated`)
    },
    onError: (e) => {
      refresh()
      toast.error(e instanceof ApiError ? e.message : 'Could not update member')
    },
  })

  return (
    <>
      <Panel
        title="Team members"
        actions={isOwner && <Button size="sm" icon={<UserPlus className="size-3.5" />} onClick={() => { setErrors({}); setFormError(''); setAdding(true) }}>Add member</Button>}
      >
        {members.isError ? (
          <ErrorState error={members.error} onRetry={() => void members.refetch()} />
        ) : !members.data ? (
          <Spinner />
        ) : (
          <ul className="divide-y divide-line">
            {members.data.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 font-medium">
                    <span className="truncate">{m.full_name}</span>
                    {m.id === me.id && <span className="text-xs font-normal text-ink-3">You</span>}
                    {!m.is_active && <Badge dot={false}>Deactivated</Badge>}
                  </p>
                  <p className="truncate text-sm text-ink-3">{m.email} · {m.last_login ? `signed in ${relative(m.last_login)}` : 'never signed in'}</p>
                </div>
                {isOwner && m.id !== me.id ? (
                  <>
                    <Select aria-label={`Role for ${m.full_name}`} className="w-32!" value={m.role} disabled={update.isPending} onChange={(e) => update.mutate({ id: m.id, role: e.target.value as Role })}>
                      {Object.entries(ROLE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </Select>
                    <Button size="sm" variant="ghost" onClick={() => update.mutate({ id: m.id, is_active: !m.is_active })}>
                      {m.is_active ? 'Deactivate' : 'Reactivate'}
                    </Button>
                  </>
                ) : (
                  <span className="text-sm text-ink-2">{ROLE_LABEL[m.role]}</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <p className="mt-3 text-sm text-ink-3">
        Staff take and ship orders and receive deliveries. Managers also manage products, stock, suppliers and purchasing. Owners also manage the team and organization.
        {me.organization.is_demo && ' Team changes are disabled in the shared demo workspace.'}
      </p>
      <Dialog
        open={adding}
        onClose={() => setAdding(false)}
        title="Add team member"
        description="No email is sent. Give them the temporary password and ask them to change it."
        footer={
          <>
            <Button variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>
            <Button variant="primary" loading={create.isPending} disabled={!form.full_name || !form.email || form.password.length < 8} onClick={() => create.mutate()}>Add member</Button>
          </>
        }
      >
        <div className="space-y-4">
          {formError && <Alert>{formError}</Alert>}
          <Field label="Name" error={errors.full_name}>{(p) => <Input {...p} value={form.full_name} onChange={(e) => setForm((f) => ({ ...f, full_name: e.target.value }))} />}</Field>
          <Field label="Email" error={errors.email}>{(p) => <Input {...p} type="email" autoComplete="off" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />}</Field>
          <Field label="Role" error={errors.role}>
            {(p) => (
              <Select {...p} value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value as Role }))}>
                {Object.entries(ROLE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
            )}
          </Field>
          <Field label="Temporary password" hint="At least 8 characters." error={errors.password}>
            {(p) => <Input {...p} type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} />}
          </Field>
        </div>
      </Dialog>
    </>
  )
}

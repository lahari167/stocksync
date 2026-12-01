import { useMutation } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useToast } from '../../components/overlay'
import { Button, Field, Input, Panel } from '../../components/ui'
import { api, ApiError, setAccessToken } from '../../lib/api'
import { useAuth, useUser } from '../../lib/auth'
import { ROLE_LABEL } from '../../lib/format'
import type { Me } from '../../lib/types'

export function ProfileTab() {
  const auth = useAuth()
  const user = useUser()
  const toast = useToast()
  const [name, setName] = useState(user.full_name)
  const [pw, setPw] = useState({ current_password: '', new_password: '' })
  const [errors, setErrors] = useState<Record<string, string>>({})

  const saveName = useMutation({
    mutationFn: () => api<Me>('/auth/me', { method: 'PATCH', body: { full_name: name } }),
    onSuccess: (me) => { auth.updateUser({ full_name: me.full_name }); toast.success('Name updated') },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not save'),
  })
  const changePassword = useMutation({
    mutationFn: () => api<{ access: string }>('/auth/change-password', { body: pw }),
    onSuccess: ({ access }) => { setAccessToken(access); setPw({ current_password: '', new_password: '' }); setErrors({}); toast.success('Password changed. Other devices were signed out.') },
    onError: (e) => {
      if (e instanceof ApiError) {
        const f = e.fieldErrors()
        setErrors(f.non_field_errors ? { new_password: f.non_field_errors } : f)
        if (!Object.keys(f).length) toast.error(e.message)
      }
    },
  })

  return (
    <div className="space-y-5">
      <Panel title="Profile">
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); saveName.mutate() }}>
          <div className="grid gap-4 p-4 sm:grid-cols-2">
            <Field label="Name">{(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
            <Field label="Email" hint={`${ROLE_LABEL[user.role]} at ${user.organization.name}`}>{(p) => <Input {...p} value={user.email} disabled />}</Field>
          </div>
          <div className="flex justify-end border-t border-line px-4 py-3">
            <Button type="submit" variant="primary" loading={saveName.isPending} disabled={!name.trim() || name === user.full_name}>Save name</Button>
          </div>
        </form>
      </Panel>
      <Panel title="Password">
        {user.organization.is_demo ? (
          <p className="p-4 text-sm text-ink-2">Password changes are disabled in the shared demo workspace, because other visitors sign in with these accounts.</p>
        ) : (
          <form onSubmit={(e: FormEvent) => { e.preventDefault(); changePassword.mutate() }}>
            <div className="grid gap-4 p-4 sm:grid-cols-2">
              <Field label="Current password" error={errors.current_password}>
                {(p) => <Input {...p} type="password" autoComplete="current-password" value={pw.current_password} onChange={(e) => setPw((v) => ({ ...v, current_password: e.target.value }))} />}
              </Field>
              <Field label="New password" error={errors.new_password} hint="At least 8 characters.">
                {(p) => <Input {...p} type="password" autoComplete="new-password" value={pw.new_password} onChange={(e) => setPw((v) => ({ ...v, new_password: e.target.value }))} />}
              </Field>
            </div>
            <div className="flex justify-end border-t border-line px-4 py-3">
              <Button type="submit" loading={changePassword.isPending} disabled={!pw.current_password || pw.new_password.length < 8}>Change password</Button>
            </div>
          </form>
        )}
      </Panel>
    </div>
  )
}

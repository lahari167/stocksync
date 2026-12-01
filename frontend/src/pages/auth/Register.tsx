import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Alert, Button, Field, Input } from '../../components/ui'
import { ApiError } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { AuthLayout } from './AuthLayout'

export default function Register() {
  const auth = useAuth()
  const navigate = useNavigate()
  const [form, setForm] = useState({ organization_name: '', full_name: '', email: '', password: '' })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    setErrors({})
    try {
      await auth.register(form)
      navigate('/onboarding', { replace: true })
    } catch (err) {
      if (err instanceof ApiError) {
        const fields = err.fieldErrors()
        setErrors(fields)
        if (!Object.keys(fields).length || fields.non_field_errors) setError(fields.non_field_errors ?? err.message)
      } else setError('Could not create the workspace. Try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthLayout
      title="Create your workspace"
      subtitle="You’ll be the owner. Invite your team once you’re set up."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" className="font-medium text-accent hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert>{error}</Alert>}
        <Field label="Business name" error={errors.organization_name}>
          {(p) => <Input {...p} autoComplete="organization" value={form.organization_name} onChange={set('organization_name')} />}
        </Field>
        <Field label="Your name" error={errors.full_name}>
          {(p) => <Input {...p} autoComplete="name" value={form.full_name} onChange={set('full_name')} />}
        </Field>
        <Field label="Work email" error={errors.email}>
          {(p) => <Input {...p} type="email" autoComplete="email" value={form.email} onChange={set('email')} />}
        </Field>
        <Field label="Password" hint="At least 8 characters. Avoid common words." error={errors.password}>
          {(p) => (
            <Input {...p} type="password" autoComplete="new-password" value={form.password} onChange={set('password')} />
          )}
        </Field>
        <Button
          type="submit"
          variant="primary"
          className="w-full"
          loading={loading}
          disabled={Object.values(form).some((v) => !v.trim())}
        >
          Create workspace
        </Button>
      </form>
    </AuthLayout>
  )
}

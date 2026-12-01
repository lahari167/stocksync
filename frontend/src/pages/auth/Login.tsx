import { useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Alert, Button, Field, Input } from '../../components/ui'
import { ApiError } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { DEMO_ACCOUNTS } from '../../lib/queries'
import { AuthLayout } from './AuthLayout'

export default function Login() {
  const auth = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from ?? '/app'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const signIn = async (e?: string, p?: string) => {
    setLoading(true)
    setError('')
    try {
      const user = await auth.login(e ?? email, p ?? password)
      navigate(!user.organization.onboarding_completed && user.role === 'owner' ? '/onboarding' : from, {
        replace: true,
      })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not sign in. Try again.')
    } finally {
      setLoading(false)
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    void signIn()
  }

  return (
    <AuthLayout
      title="Sign in to StockSync"
      subtitle="Use the email your workspace owner set up for you."
      footer={
        <>
          New to StockSync?{' '}
          <Link to="/register" className="font-medium text-accent hover:underline">
            Create a workspace
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert>{error}</Alert>}
        <Field label="Email">
          {(p) => (
            <Input {...p} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          )}
        </Field>
        <Field label="Password">
          {(p) => (
            <Input
              {...p}
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
        <Button type="submit" variant="primary" className="w-full" loading={loading} disabled={!email || !password}>
          Sign in
        </Button>
      </form>
      <div className="mt-5 border-t border-line pt-4">
        <p className="text-sm text-ink-2">Exploring? Open the demo store as:</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {(['owner', 'manager', 'staff'] as const).map((role) => (
            <Button
              key={role}
              size="sm"
              disabled={loading}
              onClick={() => void signIn(DEMO_ACCOUNTS[role], DEMO_ACCOUNTS.password)}
            >
              {role[0]!.toUpperCase() + role.slice(1)}
            </Button>
          ))}
        </div>
      </div>
    </AuthLayout>
  )
}

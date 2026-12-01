import { useMutation, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Check, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { Logo } from '../../components/Logo'
import { useToast } from '../../components/overlay'
import { Alert, Button, Field, Input, Select, Spinner, Textarea } from '../../components/ui'
import { api, ApiError } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { keys } from '../../lib/queries'
import type { Category, Organization } from '../../lib/types'

const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'INR', 'JPY', 'NZD', 'SGD', 'ZAR']
const TIMEZONES = [
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Australia/Sydney',
]

const STEPS = ['Business details', 'Product categories', 'Ready'] as const

export default function Onboarding() {
  const auth = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const qc = useQueryClient()
  const [step, setStep] = useState(0)

  const org = auth.status === 'authenticated' ? auth.user.organization : null
  const [details, setDetails] = useState(() => ({
    name: org?.name ?? '',
    currency: org?.currency ?? 'USD',
    timezone: org?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC',
    email: org?.email ?? '',
    phone: org?.phone ?? '',
    address: org?.address ?? '',
    default_low_stock_threshold: String(org?.default_low_stock_threshold ?? 10),
  }))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [categoryDraft, setCategoryDraft] = useState('')
  const [categories, setCategories] = useState<Category[]>([])
  const [catError, setCatError] = useState('')

  const saveDetails = useMutation({
    mutationFn: () =>
      api<Organization>('/organization', {
        method: 'PATCH',
        body: { ...details, default_low_stock_threshold: Number(details.default_low_stock_threshold) || 0 },
      }),
    onSuccess: (o) => {
      auth.updateOrganization(o)
      setStep(1)
    },
    onError: (e) => e instanceof ApiError && setErrors(e.fieldErrors()),
  })

  const addCategory = useMutation({
    mutationFn: (name: string) => api<Category>('/categories', { body: { name } }),
    onSuccess: (c) => {
      setCategories((cs) => [...cs, c])
      setCategoryDraft('')
      setCatError('')
      void qc.invalidateQueries({ queryKey: keys.categories })
    },
    onError: (e) => setCatError(e instanceof ApiError ? (e.fieldErrors().name ?? e.message) : 'Could not add category'),
  })

  const removeCategory = useMutation({
    mutationFn: (id: number) => api(`/categories/${id}`, { method: 'DELETE' }),
    onSuccess: (_, id) => setCategories((cs) => cs.filter((c) => c.id !== id)),
  })

  const finish = useMutation({
    mutationFn: () => api<Organization>('/organization/complete-onboarding', { method: 'POST' }),
    onSuccess: (o) => {
      auth.updateOrganization(o)
      toast.success('Workspace ready')
      navigate('/app', { replace: true })
    },
    onError: () => toast.error('Could not finish setup. Try again.'),
  })

  if (auth.status === 'loading') return <Spinner />
  if (auth.status === 'anonymous') return <Navigate to="/login" replace />
  if (auth.user.role !== 'owner' || auth.user.organization.onboarding_completed) return <Navigate to="/app" replace />

  const submitDetails = (e: FormEvent) => {
    e.preventDefault()
    setErrors({})
    saveDetails.mutate()
  }

  const set = (k: keyof typeof details) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setDetails((d) => ({ ...d, [k]: e.target.value }))

  return (
    <div className="min-h-dvh bg-canvas">
      <header className="flex items-center justify-between px-5 py-5 sm:px-8">
        <Logo withText />
        <button onClick={() => void auth.logout()} className="text-sm text-ink-2 hover:text-ink">
          Sign out
        </button>
      </header>
      <main className="mx-auto grid max-w-4xl gap-8 px-4 pt-4 pb-16 md:grid-cols-[200px_1fr] md:pt-10">
        <ol className="flex gap-4 md:flex-col md:gap-3" aria-label="Setup progress">
          {STEPS.map((label, i) => (
            <li key={label} className="flex items-center gap-2.5 text-sm" aria-current={i === step ? 'step' : undefined}>
              <span
                className={clsx(
                  'flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold',
                  i < step && 'border-accent bg-accent text-white',
                  i === step && 'border-accent text-accent',
                  i > step && 'border-line-strong text-ink-3',
                )}
              >
                {i < step ? <Check className="size-3.5" /> : i + 1}
              </span>
              <span className={clsx('max-md:hidden', i === step ? 'font-medium text-ink' : 'text-ink-2')}>{label}</span>
            </li>
          ))}
        </ol>

        <section className="rounded-lg border border-line bg-surface shadow-panel">
          {step === 0 && (
            <form onSubmit={submitDetails} noValidate>
              <div className="border-b border-line px-5 py-4 sm:px-6">
                <h1 className="text-lg font-semibold">Tell us about your business</h1>
                <p className="mt-0.5 text-sm text-ink-2">These appear on invoices and set how money and dates are shown.</p>
              </div>
              <div className="grid gap-4 px-5 py-5 sm:grid-cols-2 sm:px-6">
                <Field label="Business name" error={errors.name} className="sm:col-span-2">
                  {(p) => <Input {...p} value={details.name} onChange={set('name')} />}
                </Field>
                <Field label="Currency" error={errors.currency}>
                  {(p) => (
                    <Select {...p} value={details.currency} onChange={set('currency')}>
                      {CURRENCIES.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label="Time zone" error={errors.timezone}>
                  {(p) => (
                    <Select {...p} value={details.timezone} onChange={set('timezone')}>
                      {[...new Set([details.timezone, ...TIMEZONES])].map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label="Business email" error={errors.email}>
                  {(p) => <Input {...p} type="email" value={details.email} onChange={set('email')} />}
                </Field>
                <Field label="Phone" error={errors.phone}>
                  {(p) => <Input {...p} type="tel" value={details.phone} onChange={set('phone')} />}
                </Field>
                <Field label="Address" hint="Printed on invoices." error={errors.address} className="sm:col-span-2">
                  {(p) => <Textarea {...p} rows={2} value={details.address} onChange={set('address')} />}
                </Field>
                <Field
                  label="Default low-stock threshold"
                  hint="New products warn when available stock falls to this number."
                  error={errors.default_low_stock_threshold}
                >
                  {(p) => (
                    <Input
                      {...p}
                      type="number"
                      min={0}
                      inputMode="numeric"
                      value={details.default_low_stock_threshold}
                      onChange={set('default_low_stock_threshold')}
                    />
                  )}
                </Field>
              </div>
              <div className="flex justify-end border-t border-line px-5 py-3 sm:px-6">
                <Button type="submit" variant="primary" loading={saveDetails.isPending} disabled={!details.name.trim()}>
                  Continue
                </Button>
              </div>
            </form>
          )}

          {step === 1 && (
            <div>
              <div className="border-b border-line px-5 py-4 sm:px-6">
                <h1 className="text-lg font-semibold">How do you group your products?</h1>
                <p className="mt-0.5 text-sm text-ink-2">
                  Add a few categories now, or skip and import them later with a CSV.
                </p>
              </div>
              <div className="px-5 py-5 sm:px-6">
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (categoryDraft.trim()) addCategory.mutate(categoryDraft.trim())
                  }}
                >
                  <Input
                    aria-label="Category name"
                    placeholder="e.g. Kitchen, Bath, Stationery"
                    value={categoryDraft}
                    onChange={(e) => setCategoryDraft(e.target.value)}
                  />
                  <Button type="submit" loading={addCategory.isPending} disabled={!categoryDraft.trim()}>
                    Add
                  </Button>
                </form>
                {catError && <p className="mt-2 text-sm text-danger">{catError}</p>}
                {categories.length > 0 ? (
                  <ul className="mt-4 flex flex-wrap gap-2">
                    {categories.map((c) => (
                      <li
                        key={c.id}
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-line bg-canvas pr-1 pl-2.5 text-sm"
                      >
                        {c.name}
                        <button
                          onClick={() => removeCategory.mutate(c.id)}
                          className="rounded p-0.5 text-ink-3 hover:bg-hover hover:text-ink"
                          aria-label={`Remove ${c.name}`}
                        >
                          <X className="size-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-4 text-sm text-ink-3">No categories yet.</p>
                )}
              </div>
              <div className="flex justify-between border-t border-line px-5 py-3 sm:px-6">
                <Button variant="ghost" onClick={() => setStep(0)}>
                  Back
                </Button>
                <Button variant="primary" onClick={() => setStep(2)}>
                  {categories.length ? 'Continue' : 'Skip for now'}
                </Button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div>
              <div className="border-b border-line px-5 py-4 sm:px-6">
                <h1 className="text-lg font-semibold">You’re set up</h1>
                <p className="mt-0.5 text-sm text-ink-2">Here’s what most shops do first.</p>
              </div>
              <ol className="divide-y divide-line">
                {[
                  ['Add products', 'One by one, or import your catalog from a CSV with opening stock.'],
                  ['Add suppliers', 'Link them to products so purchase orders prefill costs.'],
                  ['Invite your team', 'Managers handle stock and purchasing; staff take orders and receive goods.'],
                ].map(([t, d], i) => (
                  <li key={t} className="flex gap-3 px-5 py-3.5 sm:px-6">
                    <span className="num mt-0.5 text-sm text-ink-3">{i + 1}</span>
                    <div>
                      <p className="text-base font-medium">{t}</p>
                      <p className="text-sm text-ink-2">{d}</p>
                    </div>
                  </li>
                ))}
              </ol>
              {finish.isError && (
                <div className="px-5 pb-3 sm:px-6">
                  <Alert>Could not finish setup. Try again.</Alert>
                </div>
              )}
              <div className="flex justify-between border-t border-line px-5 py-3 sm:px-6">
                <Button variant="ghost" onClick={() => setStep(1)}>
                  Back
                </Button>
                <Button variant="primary" loading={finish.isPending} onClick={() => finish.mutate()}>
                  Go to StockSync
                </Button>
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  )
}

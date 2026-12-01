import { ArrowRight } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Logo } from '../components/Logo'
import { Button, LinkButton, StockBadge } from '../components/ui'
import { useAuth } from '../lib/auth'
import { DEMO_ACCOUNTS } from '../lib/queries'

const SAMPLE = [
  { name: 'Stoneware Mug — Sage', sku: 'KIT-MUG-SAG', onHand: 95, reserved: 8, status: 'in_stock' },
  { name: 'Hand-Poured Candle — Cedar', sku: 'HOM-CDL-CED', onHand: 22, reserved: 6, status: 'low_stock' },
  { name: 'Walnut Cutting Board', sku: 'KIT-BRD-WAL', onHand: 1, reserved: 1, status: 'out_of_stock' },
  { name: 'Dot Grid Notebook A5', sku: 'STA-NB-A5', onHand: 148, reserved: 0, status: 'in_stock' },
  { name: 'Wool Throw Blanket', sku: 'HOM-THR-WOL', onHand: 20, reserved: 3, status: 'in_stock' },
]

const POINTS = [
  {
    title: 'Orders reserve stock the moment they’re placed',
    body: 'Every order locks the products it touches, checks what is actually available and holds it. Two customers can’t buy the last unit twice.',
  },
  {
    title: 'Receive deliveries as they really arrive',
    body: 'Record a partial pallet today and the rest next week. Stock updates on receipt and the purchase order tracks what is still outstanding.',
  },
  {
    title: 'A ledger behind every number',
    body: 'Each change to stock is written once and never edited: who, when, why and against which order. Adjustments require a reason.',
  },
  {
    title: 'Margins from what things actually cost',
    body: 'Revenue, cost of goods and gross profit come from the cost recorded on each order line, not from estimates.',
  },
]

export default function Landing() {
  const auth = useAuth()
  const navigate = useNavigate()
  const [demoLoading, setDemoLoading] = useState(false)
  const [demoError, setDemoError] = useState('')

  const openDemo = async () => {
    setDemoLoading(true)
    setDemoError('')
    try {
      await auth.login(DEMO_ACCOUNTS.owner, DEMO_ACCOUNTS.password)
      navigate('/app')
    } catch {
      setDemoError('The demo workspace isn’t available on this server. Create a workspace instead.')
    } finally {
      setDemoLoading(false)
    }
  }

  return (
    <div className="min-h-dvh bg-surface">
      <header className="border-b border-line">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5 sm:px-8">
          <Link to="/" aria-label="StockSync home">
            <Logo withText />
          </Link>
          <nav className="flex items-center gap-2">
            {auth.status === 'authenticated' ? (
              <LinkButton to="/app" variant="primary" size="sm">
                Open StockSync
              </LinkButton>
            ) : (
              <>
                <LinkButton to="/login" variant="ghost" size="sm">
                  Sign in
                </LinkButton>
                <LinkButton to="/register" variant="primary" size="sm">
                  Create workspace
                </LinkButton>
              </>
            )}
          </nav>
        </div>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl gap-12 px-5 pt-16 pb-20 sm:px-8 lg:grid-cols-[1fr_1.15fr] lg:items-center lg:pt-24">
          <div>
            <h1 className="max-w-[16ch] text-[34px] leading-[1.1] font-semibold tracking-[-0.025em] text-ink sm:text-[44px]">
              Know what’s on the shelf, what’s promised, and what’s on the way.
            </h1>
            <p className="mt-5 max-w-[52ch] text-lg leading-7 text-ink-2">
              StockSync keeps inventory, customer orders and supplier deliveries in one ledger for small shops and
              independent retailers. No spreadsheets drifting out of date, no overselling the last unit.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <LinkButton to="/register" variant="primary" icon={<ArrowRight className="size-4" />} className="flex-row-reverse">
                Create your workspace
              </LinkButton>
              <Button onClick={openDemo} loading={demoLoading}>
                Explore the demo store
              </Button>
            </div>
            {demoError && <p className="mt-3 text-sm text-danger">{demoError}</p>}
            <p className="mt-4 text-sm text-ink-3">Free to run yourself. Owner, manager and staff roles included.</p>
          </div>

          <figure aria-label="Product inventory preview" className="min-w-0">
            <div className="overflow-hidden rounded-lg border border-line bg-surface shadow-float">
              <div className="flex items-center justify-between border-b border-line px-4 py-3">
                <span className="text-sm font-semibold">Products</span>
                <span className="text-xs text-ink-3">28 active · 6 low · 4 out</span>
              </div>
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-line text-xs text-ink-3">
                    <th className="px-4 py-2 font-medium">Product</th>
                    <th className="px-4 py-2 text-right font-medium">On hand</th>
                    <th className="hidden px-4 py-2 text-right font-medium sm:table-cell">Reserved</th>
                    <th className="px-4 py-2 text-right font-medium">Available</th>
                    <th className="hidden px-4 py-2 font-medium sm:table-cell">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {SAMPLE.map((row) => (
                    <tr key={row.sku} className="border-b border-line last:border-0">
                      <td className="px-4 py-2.5">
                        <span className="block font-medium text-ink">{row.name}</span>
                        <span className="text-xs text-ink-3">{row.sku}</span>
                      </td>
                      <td className="num px-4 text-right">{row.onHand}</td>
                      <td className="num hidden px-4 text-right text-ink-2 sm:table-cell">{row.reserved}</td>
                      <td className="num px-4 text-right font-medium">{row.onHand - row.reserved}</td>
                      <td className="hidden px-4 sm:table-cell">
                        <StockBadge status={row.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <figcaption className="mt-3 text-sm text-ink-3">
              Sample data. Available is always on hand minus what open orders have reserved.
            </figcaption>
          </figure>
        </section>

        <section className="border-t border-line bg-canvas">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8">
            <h2 className="max-w-[28ch] text-2xl leading-8 font-semibold tracking-[-0.015em]">
              Built around the four things that go wrong in a stockroom.
            </h2>
            <dl className="mt-10 grid gap-x-12 gap-y-8 border-t border-line pt-8 md:grid-cols-2">
              {POINTS.map((p) => (
                <div key={p.title}>
                  <dt className="text-base font-semibold text-ink">{p.title}</dt>
                  <dd className="mt-1.5 max-w-[60ch] text-base leading-6 text-ink-2">{p.body}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-6 text-sm text-ink-3 sm:px-8">
          <span>StockSync</span>
          <span>
            <a className="hover:text-ink" href="/api/docs">
              API documentation
            </a>
          </span>
        </div>
      </footer>
    </div>
  )
}

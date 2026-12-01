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
      <header className="bg-shell">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-5 sm:px-8">
          <Link to="/" aria-label="StockSync home">
            <Logo withText onDark />
          </Link>
          <nav className="flex items-center gap-4 text-sm">
            {auth.status === 'authenticated' ? (
              <Link to="/app" className="text-white underline">
                Open StockSync
              </Link>
            ) : (
              <>
                <Link to="/login" className="text-white/75 hover:text-white">
                  Sign in
                </Link>
                <Link to="/register" className="text-white underline decoration-[#E2631F] decoration-2">
                  Create workspace
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main>
        <section className="bg-shell text-white">
          <div className="mx-auto max-w-6xl px-5 pt-14 pb-40 sm:px-8 sm:pt-20">
            <h1 className="max-w-[22ch] text-[36px] leading-[1.05] font-semibold tracking-[-0.03em] sm:text-[60px]">
              Know what’s on the shelf, what’s promised, and what’s on the way.
            </h1>
            <div className="mt-8 grid gap-6 border-t border-white/20 pt-6 md:grid-cols-[1fr_auto] md:items-end">
              <p className="max-w-[58ch] text-lg leading-7 text-white/75">
                StockSync keeps inventory, customer orders and supplier deliveries in one ledger for small shops and
                independent retailers. No spreadsheets drifting out of date, no overselling the last unit.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <LinkButton to="/register" variant="primary" icon={<ArrowRight className="size-4" />} className="flex-row-reverse">
                  Create your workspace
                </LinkButton>
                <Button onClick={openDemo} loading={demoLoading}>
                  Explore the demo store
                </Button>
              </div>
            </div>
            {demoError && <p className="mt-3 text-sm text-[#ff9d9d]">{demoError}</p>}
          </div>
        </section>

        <figure aria-label="Product inventory preview" className="mx-auto -mt-28 mb-14 max-w-6xl min-w-0 px-5 sm:px-8">
          <div className="border border-ink bg-surface">
            <div className="flex items-center justify-between border-b border-ink px-4 py-3 font-mono">
              <span className="text-sm font-medium">Products</span>
              <span className="text-xs text-ink-3">28 active · 6 low · 4 out</span>
            </div>
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-canvas font-mono text-xs text-ink-2">
                  <th className="hidden px-4 py-2 font-medium md:table-cell">SKU</th>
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
                    <td className="hidden px-4 py-3 font-mono text-ink-2 md:table-cell">{row.sku}</td>
                    <td className="px-4 py-3 font-medium text-ink">{row.name}</td>
                    <td className="num px-4 text-right font-mono">{row.onHand}</td>
                    <td className="num hidden px-4 text-right font-mono text-ink-2 sm:table-cell">{row.reserved}</td>
                    <td className="num px-4 text-right font-mono font-medium">{row.onHand - row.reserved}</td>
                    <td className="hidden px-4 sm:table-cell">
                      <StockBadge status={row.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <figcaption className="mt-3 text-sm text-ink-3">
            Sample data. Available is always on hand minus what open orders have reserved. Free to run yourself.
          </figcaption>
        </figure>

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

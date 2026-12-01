import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Logo } from '../../components/Logo'

export function AuthLayout({ title, subtitle, children, footer }: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="px-5 py-5 sm:px-8">
        <Link to="/" aria-label="StockSync home">
          <Logo withText />
        </Link>
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pt-6 pb-16 sm:pt-14">
        <div className="w-full max-w-[400px]">
          <h1 className="text-xl font-semibold tracking-[-0.01em]">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-ink-2">{subtitle}</p>}
          <div className="mt-6 rounded-lg border border-line bg-surface p-5 shadow-panel sm:p-6">{children}</div>
          {footer && <div className="mt-5 text-center text-sm text-ink-2">{footer}</div>}
        </div>
      </main>
    </div>
  )
}

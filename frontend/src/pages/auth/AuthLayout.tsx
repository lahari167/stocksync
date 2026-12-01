import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Logo } from '../../components/Logo'

export function AuthLayout({ title, subtitle, children, footer }: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="grid min-h-dvh grid-cols-1 grid-rows-[auto_1fr] bg-surface lg:grid-cols-[360px_1fr] lg:grid-rows-1">
      <header className="flex flex-col justify-between bg-shell px-5 py-4 sm:px-8 lg:py-8">
        <Link to="/" aria-label="StockSync home">
          <Logo withText onDark />
        </Link>
        <p className="font-mono text-sm leading-6 text-white/60 max-lg:hidden">
          On hand − reserved
          <br />= available
        </p>
      </header>
      <main className="flex items-start px-5 pt-8 pb-16 sm:px-12 lg:items-center lg:pt-16">
        <div className="w-full max-w-[400px] max-lg:mx-auto">
          <h1 className="text-xl font-semibold tracking-[-0.01em]">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-ink-2">{subtitle}</p>}
          <div className="mt-6 border-t border-ink pt-6">{children}</div>
          {footer && <div className="mt-6 text-sm text-ink-2">{footer}</div>}
        </div>
      </main>
    </div>
  )
}

import clsx from 'clsx'
import {
  BarChart3,
  Boxes,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Menu,
  ScrollText,
  Settings,
  ShoppingCart,
  Truck,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { NavLink, Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { ROLE_LABEL } from '../lib/format'
import type { Role } from '../lib/types'
import { Logo } from './Logo'
import { Spinner } from './ui'

const NAV: { to: string; label: string; icon: typeof Boxes; end?: boolean; min?: Role }[] = [
  { to: '/app', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/app/products', label: 'Products', icon: Boxes },
  { to: '/app/orders', label: 'Orders', icon: ShoppingCart },
  { to: '/app/purchase-orders', label: 'Purchase orders', icon: ClipboardList },
  { to: '/app/suppliers', label: 'Suppliers', icon: Truck },
  { to: '/app/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/app/audit', label: 'Audit log', icon: ScrollText, min: 'manager' },
  { to: '/app/settings', label: 'Settings', icon: Settings },
]

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const auth = useAuth()
  if (auth.status !== 'authenticated') return null
  const { user } = auth
  const initials = user.full_name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center gap-2.5 border-b border-line px-4">
        <Logo />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-ink" title={user.organization.name}>
            {user.organization.name}
          </p>
          {user.organization.is_demo && <p className="text-xs text-ink-3">Demo workspace</p>}
        </div>
      </div>
      <nav aria-label="Main" className="flex-1 overflow-y-auto px-2 py-3">
        <ul className="space-y-0.5">
          {NAV.filter((n) => !n.min || auth.can(n.min)).map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                end={item.end}
                onClick={onNavigate}
                className={({ isActive }) =>
                  clsx(
                    'flex h-8 items-center gap-2.5 rounded-md px-2.5 text-base font-medium transition-colors duration-100 max-lg:h-10',
                    isActive ? 'bg-accent-soft text-accent' : 'text-ink-2 hover:bg-hover hover:text-ink',
                  )
                }
              >
                <item.icon className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
                {item.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <div className="flex items-center gap-2.5 border-t border-line p-3">
        <span
          className="flex size-8 shrink-0 items-center justify-center rounded-full bg-ink text-xs font-semibold text-white"
          aria-hidden
        >
          {initials}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-ink">{user.full_name}</p>
          <p className="truncate text-xs text-ink-3">{ROLE_LABEL[user.role]}</p>
        </div>
        <button
          onClick={() => void auth.logout()}
          className="rounded-md p-1.5 text-ink-3 hover:bg-hover hover:text-ink"
          aria-label="Sign out"
          title="Sign out"
        >
          <LogOut className="size-4" />
        </button>
      </div>
    </div>
  )
}

export function AppShell() {
  const auth = useAuth()
  const location = useLocation()
  const [drawer, setDrawer] = useState(false)
  const mainRef = useRef<HTMLElement>(null)

  useEffect(() => {
    setDrawer(false)
    mainRef.current?.scrollTo({ top: 0 })
  }, [location.pathname])

  useEffect(() => {
    if (!drawer) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setDrawer(false)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [drawer])

  if (auth.status === 'loading') return <Spinner label="Loading your workspace" />
  if (auth.status === 'anonymous')
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  if (!auth.user.organization.onboarding_completed && auth.user.role === 'owner')
    return <Navigate to="/onboarding" replace />

  return (
    <div className="min-h-dvh lg:pl-[232px] print:pl-0">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <aside className="fixed inset-y-0 left-0 hidden w-[232px] border-r border-line bg-surface lg:block print:hidden">
        <Sidebar />
      </aside>

      {/* Mobile top bar */}
      <div className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-surface px-4 lg:hidden print:hidden">
        <button
          onClick={() => setDrawer(true)}
          className="-ml-1.5 rounded-md p-1.5 text-ink-2 hover:bg-hover"
          aria-label="Open navigation"
          aria-expanded={drawer}
        >
          <Menu className="size-5" />
        </button>
        <Logo />
        <span className="truncate text-sm font-semibold">{auth.user.organization.name}</span>
      </div>

      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="animate-fade-in absolute inset-0 bg-ink/35" onClick={() => setDrawer(false)} />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Navigation"
            className="animate-drawer-in absolute inset-y-0 left-0 w-[272px] max-w-[85vw] bg-surface shadow-float"
          >
            <button
              onClick={() => setDrawer(false)}
              className="absolute top-3.5 right-3 rounded-md p-1.5 text-ink-3 hover:bg-hover"
              aria-label="Close navigation"
            >
              <X className="size-4" />
            </button>
            <Sidebar onNavigate={() => setDrawer(false)} />
          </div>
        </div>
      )}

      <main id="main" ref={mainRef} className="mx-auto w-full max-w-[1280px] px-4 py-5 sm:px-6 sm:py-6 print:p-0">
        <Outlet />
      </main>
    </div>
  )
}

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

function UserBlock() {
  const auth = useAuth()
  if (auth.status !== 'authenticated') return null
  const { user } = auth
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0 lg:text-right">
        <p className="truncate text-sm font-medium text-white">{user.full_name}</p>
        <p className="truncate text-xs text-white/60">{ROLE_LABEL[user.role]}</p>
      </div>
      <button
        onClick={() => void auth.logout()}
        className="rounded-md p-2 text-white/70 hover:bg-white/10 hover:text-white"
        aria-label="Sign out"
        title="Sign out"
      >
        <LogOut className="size-4" />
      </button>
    </div>
  )
}

function NavList({ stacked, onNavigate }: { stacked?: boolean; onNavigate?: () => void }) {
  const auth = useAuth()
  if (auth.status !== 'authenticated') return null
  return (
    <nav aria-label="Main">
      <ul className={stacked ? 'py-2' : 'flex items-stretch gap-1'}>
        {NAV.filter((n) => !n.min || auth.can(n.min)).map((item) => (
          <li key={item.to}>
            <NavLink
              to={item.to}
              end={item.end}
              onClick={onNavigate}
              className={({ isActive }) =>
                clsx(
                  'flex items-center gap-2 text-base font-medium whitespace-nowrap transition-colors duration-100',
                  stacked ? 'h-11 px-4' : 'h-10 border-b-[3px] px-3 pt-[3px]',
                  stacked && (isActive ? 'bg-white text-shell' : 'text-white/70 hover:text-white'),
                  !stacked && (isActive ? 'border-[#E2631F] text-white' : 'border-transparent text-white/65 hover:text-white'),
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
  )
}

function Brand() {
  const auth = useAuth()
  if (auth.status !== 'authenticated') return null
  const { organization } = auth.user
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Logo />
      <p className="truncate font-mono text-sm font-medium text-white" title={organization.name}>
        {organization.name}
      </p>
      {organization.is_demo && (
        <span className="border border-white/25 px-1.5 text-xs whitespace-nowrap text-white/70">Demo workspace</span>
      )}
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
    <div className="min-h-dvh">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <header className="bg-shell max-lg:hidden print:hidden">
        <div className="mx-auto max-w-[1280px] px-6">
          <div className="flex h-14 items-center justify-between gap-4">
            <Brand />
            <UserBlock />
          </div>
          <div className="-mx-3 overflow-x-auto">
            <NavList />
          </div>
        </div>
      </header>

      {/* Mobile top bar */}
      <div className="sticky top-0 z-30 flex h-14 items-center gap-3 bg-shell px-4 lg:hidden print:hidden">
        <button
          onClick={() => setDrawer(true)}
          className="-ml-1.5 rounded-md p-1.5 text-white/80 hover:bg-white/10"
          aria-label="Open navigation"
          aria-expanded={drawer}
        >
          <Menu className="size-5" />
        </button>
        <Logo />
        <span className="truncate font-mono text-sm font-medium text-white">{auth.user.organization.name}</span>
      </div>

      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="animate-fade-in absolute inset-0 bg-ink/35" onClick={() => setDrawer(false)} />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Navigation"
            className="animate-drawer-in absolute inset-y-0 left-0 flex w-[272px] max-w-[85vw] flex-col overflow-y-auto bg-shell shadow-float"
          >
            <button
              onClick={() => setDrawer(false)}
              className="absolute top-3.5 right-3 rounded-md p-1.5 text-white/70 hover:bg-white/10"
              aria-label="Close navigation"
            >
              <X className="size-4" />
            </button>
            <div className="flex h-14 shrink-0 items-center px-4">
              <Logo withText onDark />
            </div>
            <NavList stacked onNavigate={() => setDrawer(false)} />
            <div className="mt-auto border-t border-white/15 p-4">
              <UserBlock />
            </div>
          </div>
        </div>
      )}

      <main id="main" ref={mainRef} className="mx-auto w-full max-w-[1280px] px-4 py-5 sm:px-6 sm:py-6 print:p-0">
        <Outlet />
      </main>
    </div>
  )
}

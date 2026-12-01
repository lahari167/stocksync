import { lazy, Suspense, type ReactNode } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/AppShell'
import { Spinner } from './components/ui'
import { useAuth } from './lib/auth'
import type { Role } from './lib/types'

const Landing = lazy(() => import('./pages/Landing'))
const Login = lazy(() => import('./pages/auth/Login'))
const Register = lazy(() => import('./pages/auth/Register'))
const Onboarding = lazy(() => import('./pages/auth/Onboarding'))
const Dashboard = lazy(() => import('./pages/Dashboard'))
const ProductList = lazy(() => import('./pages/products/ProductList'))
const ProductDetail = lazy(() => import('./pages/products/ProductDetail'))
const ProductForm = lazy(() => import('./pages/products/ProductForm'))
const OrderList = lazy(() => import('./pages/orders/OrderList'))
const OrderCreate = lazy(() => import('./pages/orders/OrderCreate'))
const OrderDetail = lazy(() => import('./pages/orders/OrderDetail'))
const Invoice = lazy(() => import('./pages/orders/Invoice'))
const SupplierList = lazy(() => import('./pages/suppliers/SupplierList'))
const SupplierDetail = lazy(() => import('./pages/suppliers/SupplierDetail'))
const SupplierForm = lazy(() => import('./pages/suppliers/SupplierForm'))
const POList = lazy(() => import('./pages/purchasing/POList'))
const POCreate = lazy(() => import('./pages/purchasing/POCreate'))
const PODetail = lazy(() => import('./pages/purchasing/PODetail'))
const Analytics = lazy(() => import('./pages/Analytics'))
const AuditLog = lazy(() => import('./pages/AuditLog'))
const Settings = lazy(() => import('./pages/settings/Settings'))
const NotFound = lazy(() => import('./pages/NotFound'))

function RequireRole({ min, children }: { min: Role; children: ReactNode }) {
  const auth = useAuth()
  if (!auth.can(min)) {
    return (
      <div className="py-20 text-center">
        <p className="text-base font-medium">You don’t have access to this page</p>
        <p className="mt-1 text-sm text-ink-2">Ask an owner to change your role if you need it.</p>
      </div>
    )
  }
  return <>{children}</>
}

function PublicOnly({ children }: { children: ReactNode }) {
  const auth = useAuth()
  if (auth.status === 'loading') return <Spinner />
  if (auth.status === 'authenticated') return <Navigate to="/app" replace />
  return <>{children}</>
}

export default function App() {
  return (
    <Suspense fallback={<Spinner />}>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<PublicOnly><Login /></PublicOnly>} />
        <Route path="/register" element={<PublicOnly><Register /></PublicOnly>} />
        <Route path="/onboarding" element={<Onboarding />} />
        <Route path="/app/orders/:id/invoice" element={<Invoice />} />
        <Route path="/app" element={<AppShell />}>
          <Route index element={<Dashboard />} />
          <Route path="products" element={<ProductList />} />
          <Route path="products/new" element={<RequireRole min="manager"><ProductForm /></RequireRole>} />
          <Route path="products/:id" element={<ProductDetail />} />
          <Route path="products/:id/edit" element={<RequireRole min="manager"><ProductForm /></RequireRole>} />
          <Route path="orders" element={<OrderList />} />
          <Route path="orders/new" element={<OrderCreate />} />
          <Route path="orders/:id" element={<OrderDetail />} />
          <Route path="suppliers" element={<SupplierList />} />
          <Route path="suppliers/new" element={<RequireRole min="manager"><SupplierForm /></RequireRole>} />
          <Route path="suppliers/:id" element={<SupplierDetail />} />
          <Route path="suppliers/:id/edit" element={<RequireRole min="manager"><SupplierForm /></RequireRole>} />
          <Route path="purchase-orders" element={<POList />} />
          <Route path="purchase-orders/new" element={<RequireRole min="manager"><POCreate /></RequireRole>} />
          <Route path="purchase-orders/:id" element={<PODetail />} />
          <Route path="analytics" element={<Analytics />} />
          <Route path="audit" element={<RequireRole min="manager"><AuditLog /></RequireRole>} />
          <Route path="settings" element={<Settings />} />
          <Route path="*" element={<NotFound />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  )
}

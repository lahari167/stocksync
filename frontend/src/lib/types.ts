export type Role = 'owner' | 'manager' | 'staff'

export interface Organization {
  id: number
  name: string
  slug: string
  currency: string
  timezone: string
  email: string
  phone: string
  address: string
  tax_id: string
  default_low_stock_threshold: number
  onboarding_completed: boolean
  is_demo: boolean
  created_at: string
}

export interface Me {
  id: number
  email: string
  full_name: string
  role: Role
  organization: Organization
}

export interface Member {
  id: number
  email: string
  full_name: string
  role: Role
  is_active: boolean
  date_joined: string
  last_login: string | null
}

export interface Paginated<T> {
  count: number
  page: number
  page_size: number
  total_pages: number
  results: T[]
}

export interface Category {
  id: number
  name: string
  description: string
  product_count: number
}

export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock'

export interface SupplierLink {
  supplier_id: number
  supplier_name: string
  supplier_sku: string
  unit_cost: string | null
  is_preferred: boolean
}

export interface Product {
  id: number
  name: string
  sku: string
  barcode: string
  description: string
  category: number | null
  category_name: string | null
  unit_price: string
  unit_cost: string
  low_stock_threshold: number
  on_hand: number
  reserved: number
  available: number
  sold: number
  stock_status: StockStatus
  stock_value: string
  is_archived: boolean
  suppliers: SupplierLink[]
  created_at: string
  updated_at: string
}

export type MovementType = 'initial' | 'adjustment' | 'import' | 'reserve' | 'release' | 'sale' | 'receipt'

export interface Movement {
  id: number
  product: number
  product_name: string
  product_sku: string
  movement_type: MovementType
  on_hand_delta: number
  reserved_delta: number
  on_hand_after: number
  reserved_after: number
  reason: string
  note: string
  reference_type: string
  reference_id: number | null
  reference_label: string
  unit_cost: string | null
  created_by_name: string | null
  created_at: string
}

export type OrderStatus = 'pending' | 'confirmed' | 'fulfilled' | 'cancelled'

export interface OrderListItem {
  id: number
  number: number
  reference: string
  status: OrderStatus
  customer_name: string
  customer_email: string
  total: string
  item_count: number
  unit_count: number
  created_at: string
  confirmed_at: string | null
  fulfilled_at: string | null
  cancelled_at: string | null
}

export interface OrderItem {
  id: number
  product: number
  product_name: string
  sku: string
  quantity: number
  unit_price: string
  unit_cost: string
  line_total: string
}

export interface Order extends Omit<OrderListItem, 'item_count' | 'unit_count'> {
  customer_phone: string
  shipping_address: string
  notes: string
  tax_rate: string
  subtotal: string
  tax_amount: string
  total_cost: string
  gross_profit: string
  items: OrderItem[]
  created_by_name: string | null
  updated_at: string
  cancel_reason: string
}

export interface Supplier {
  id: number
  name: string
  contact_name: string
  email: string
  phone: string
  address: string
  website: string
  lead_time_days: number
  notes: string
  is_active: boolean
  product_count: number
  open_po_count: number
  total_purchased: string
  created_at: string
}

export type POStatus = 'draft' | 'ordered' | 'partially_received' | 'received' | 'cancelled'

export interface POListItem {
  id: number
  number: number
  reference: string
  supplier: number
  supplier_name: string
  status: POStatus
  expected_date: string | null
  total_cost: string
  units_ordered: number
  units_received: number
  created_at: string
  ordered_at: string | null
  received_at: string | null
}

export interface POItem {
  id: number
  product: number
  product_name: string
  sku: string
  quantity_ordered: number
  quantity_received: number
  quantity_outstanding: number
  unit_cost: string
  line_total: string
}

export interface Receipt {
  id: number
  note: string
  received_by_name: string | null
  created_at: string
  items: { id: number; purchase_order_item: number; product_name: string; sku: string; quantity: number }[]
}

export interface PurchaseOrder {
  id: number
  number: number
  reference: string
  supplier: number
  supplier_name: string
  status: POStatus
  expected_date: string | null
  notes: string
  total_cost: string
  items: POItem[]
  receipts: Receipt[]
  created_by_name: string | null
  created_at: string
  ordered_at: string | null
  received_at: string | null
  cancelled_at: string | null
}

export interface AuditLog {
  id: number
  action: string
  entity_type: string
  entity_id: string
  summary: string
  metadata: Record<string, unknown>
  actor: number | null
  actor_name: string | null
  actor_email: string
  ip_address: string | null
  created_at: string
}

export interface SalesTotals {
  revenue: string
  cost: string
  profit: string
  orders: number
  average_order_value: string
  margin_percent: number | null
}

export interface Overview {
  inventory: {
    cost_value: string
    retail_value: string
    units_on_hand: number
    units_reserved: number
    product_count: number
    low_stock: number
    out_of_stock: number
  }
  sales_30d: SalesTotals
  sales_prev_30d: SalesTotals
  orders: { pending: number; confirmed: number }
  purchase_orders: { open: number; drafts: number }
  generated_at: string
}

export interface SalesTrend {
  date_from: string
  date_to: string
  interval: 'day' | 'week' | 'month'
  totals: SalesTotals
  series: { period: string; revenue: string; cost: string; profit: string; orders: number }[]
}

export interface TopProduct {
  product_id: number
  name: string
  sku: string
  units: number
  orders: number
  revenue: string
  profit: string
}

export interface StockAlert {
  id: number
  name: string
  sku: string
  category: string | null
  available: number
  on_hand: number
  reserved: number
  low_stock_threshold: number
  status: 'low_stock' | 'out_of_stock'
}

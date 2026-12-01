import type { MovementType } from '../../lib/types'

export const MOVEMENT_LABEL: Record<MovementType, string> = {
  initial: 'Opening stock',
  adjustment: 'Adjustment',
  import: 'CSV import',
  reserve: 'Reserved',
  release: 'Reservation released',
  sale: 'Shipped',
  receipt: 'Received',
}

export const REASON_LABEL: Record<string, string> = {
  cycle_count: 'Cycle count',
  damaged: 'Damaged',
  lost: 'Lost or stolen',
  returned: 'Customer return',
  expired: 'Expired',
  found: 'Found stock',
  other: 'Other',
}

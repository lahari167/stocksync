# StockSync design system

Mode: **Operate** for the app, **Persuade (quiet)** for the landing page.
Reference points from the brief: Shopify Admin (information density, forms),
Linear (restraint, typography), Stripe (tables, numerals). Precision over
decoration: no gradients, glass, glows, illustrations or card mosaics.

## Color
| Token | Value | Use |
|---|---|---|
| `canvas` | `#F7F8FA` | App background |
| `surface` | `#FFFFFF` | Panels, tables, inputs |
| `ink` | `#172033` | Primary text, headings |
| `ink-2` | `#4A5468` | Secondary text (7.4:1 on white) |
| `ink-3` | `#667085` | Tertiary text, table headers (4.8:1) |
| `line` | `#E4E7EC` | Borders, dividers |
| `line-strong` | `#D0D5DD` | Input borders |
| `accent` | `#2563EB` | Primary actions, links, focus, selected nav |
| `accent-soft` | `#EEF3FE` | Selected rows, active nav background |
| `success` | `#157F3B` on `#ECF8F0` | In stock, fulfilled, received |
| `warning` | `#A15C07` on `#FEF6E7` | Low stock, pending, partial |
| `danger` | `#C0262D` on `#FDEEEE` | Out of stock, cancelled, destructive |

Color carries status only. Everything else is ink on white.

## Type
Inter Variable, self-hosted. App base 14px/20px. Scale: 12 (meta, table header),
13 (secondary), 14 (body), 16 (section title), 20 (page title), 28 (landing only up to 44).
Weights 400/500/600. All numbers in tables, metrics and money use
`font-variant-numeric: tabular-nums`. Page titles 20/600, never larger in the app.

## Shape & depth
Radius 6px controls, 8px panels, 4px badges. Borders do the separating; one
shadow (`0 1px 2px rgba(16,24,40,.05)`) on panels, a larger soft one
(`0 12px 32px -8px rgba(16,24,40,.18)`) for menus, drawers and dialogs only.

## Layout
- Sidebar 232px (white, hairline right border), collapses to a drawer < 1024px.
- Content max width 1280px, 24px gutters (16px mobile).
- Page header: title + one-line context left, primary action right.
- Tables are the primary surface: 44px rows, sticky header, right-aligned
  numerals, row click opens detail, filters in a single toolbar above.
  Below 768px tables become stacked rows showing the 3–4 fields that matter.
- Detail pages: main column (2/3) + facts rail (1/3).

## Components
Button (primary / secondary / ghost / danger, 32px default, 36px on touch), Input,
Select, Textarea, Badge (status), Table, Pagination, Toolbar, Dialog (only for
destructive confirmation and stock adjustment), Drawer (mobile nav), Toast,
EmptyState (one line + one action, no illustration), Skeleton rows.

## Motion
120–160ms ease-out on hover/press, 200ms for drawers/dialogs. One authored
moment: toasts slide in from the bottom right. Respect `prefers-reduced-motion`.

## Browser surfaces
Selection `accent-soft` with ink text; focus ring 2px accent with 2px offset;
thin neutral scrollbars; caret accent.

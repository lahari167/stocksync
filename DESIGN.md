# StockSync design system

Mode: **Operate** for the app, **Persuade (quiet)** for the landing page.
World: **warehouse manifest**. Graphite header, safety-orange action colour, square
corners, ruled ledgers, monospace for identifiers and quantities. No gradients,
glass, glows, illustrations or card mosaics.

## Color
| Token | Value | Use |
|---|---|---|
| `shell` | `#1C1F23` | Header, mobile drawer, landing hero, auth panel |
| `canvas` | `#ECEEF0` | App background |
| `surface` | `#FFFFFF` | Panels, tables, inputs |
| `ink` / `ink-2` / `ink-3` | `#16181B` / `#464B52` / `#5B6168` | Text |
| `line` / `line-strong` | `#D8DBDF` / `#B9BEC5` | Rules, input borders |
| `accent` | `#B4420C` | Primary actions, links, focus |
| `#E2631F` | graphic only | Logo and active tab rule on graphite |
| `success` / `warning` / `danger` | `#157F3B` / `#6F5900` / `#C0262D` | Stock and order status |

## Type
IBM Plex Sans (UI) and IBM Plex Mono (wordmark, SKUs, ledger headers), self-hosted.
App base 14px/20px. Numbers use tabular figures.

## Shape and layout
Radius 1-2px. Rules separate; shadows only on floating surfaces.
Desktop navigation is a two-row graphite header (identity, then tabs), not a sidebar;
below 1024px it becomes a drawer. Content max width 1280px. Tables are the primary surface.

## Motion
120-160ms ease-out on hover/press, 200ms for drawers and dialogs. Respect
`prefers-reduced-motion`.

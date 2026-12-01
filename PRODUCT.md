# StockSync — Product context

> Written from the founding brief. No user interview was run: the brief asked for
> autonomous delivery, so the assumptions below are labelled as such.

## What it is
Inventory, order and supplier management for small businesses and independent
retail stores: one place to know what is on the shelf, what is promised to
customers, and what is on its way from suppliers.

## Who uses it
- **Owner** (1 per shop, sometimes 2). Sets up the business, manages the team,
  reads margins and stock value. Uses a laptop in the back office, phone on the floor.
- **Manager.** Maintains the catalog, places purchase orders, corrects stock,
  cancels orders, reads reports.
- **Staff.** Takes and ships orders, receives deliveries at the back door,
  looks up stock. Often on a tablet or phone, often mid-task.

## Jobs, in order of frequency
1. Check whether an item is available and where its stock went.
2. Create an order, confirm it, ship it.
3. Receive a delivery against a purchase order, often partially.
4. Correct stock after a count, damage or loss — with a reason.
5. Decide what to reorder (low stock, best sellers, supplier lead times).
6. Review revenue, gross profit and inventory value for a period.

## Product truths the UI must respect
- Stock has three numbers: on hand, reserved, available. Never blur them.
- The movement ledger is append-only; history is evidence, show it as such.
- Order states: pending → confirmed → fulfilled, or cancelled. Purchase orders:
  draft → ordered → partially received → received, or cancelled.
- Money is exact (decimal); show currency consistently with the org's currency.
- Permissions are enforced by the server; the UI hides what a role cannot do.

## Tone
Plain, specific, calm. Controls say what they do ("Receive 24 units", not "Submit").
Errors name the problem and the fix. No marketing voice inside the app.

## Assumptions (not confirmed by a user)
- Primary market is US/EU small retail; default currency USD, English only.
- Most sessions are short and task-driven; dense tables beat dashboards of cards.
- Light theme only for v1 (back-office and shop-floor lighting).

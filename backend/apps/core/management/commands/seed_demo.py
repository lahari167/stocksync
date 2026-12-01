"""Create an isolated demo organization with realistic history.

    python manage.py seed_demo            # create if missing
    python manage.py seed_demo --reset    # delete and recreate

All stock changes go through the real services (orders, receipts,
adjustments), so the ledger, reservations and analytics are internally
consistent. The clock is shifted while seeding so that history spreads over
the last 120 days.
"""

from __future__ import annotations

import random
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any
from unittest import mock

from django.core.management.base import BaseCommand
from django.db import connection, transaction
from django.utils import timezone

from apps.accounts.models import Organization, Role, User
from apps.audit import service as audit
from apps.inventory.models import Category, Product
from apps.inventory.services import adjust_stock
from apps.orders import services as order_services
from apps.purchasing import services as po_services
from apps.purchasing.models import Supplier, SupplierProduct

DEMO_SLUG = "demo-juniper-goods"
DEMO_PASSWORD = "stocksync-demo"
DEMO_USERS = [
    ("owner@demo.stocksync.dev", "Maya Fernández", Role.OWNER),
    ("manager@demo.stocksync.dev", "Daniel Okafor", Role.MANAGER),
    ("staff@demo.stocksync.dev", "Priya Raman", Role.STAFF),
]

SUPPLIERS = [
    ("Cascade Ceramics", "Elena Ward", "orders@cascadeceramics.example", 10),
    ("Northfield Textiles", "Tom Brandt", "sales@northfieldtextiles.example", 14),
    ("Alder & Oak Woodworks", "Sam Lindqvist", "hello@alderoak.example", 21),
    ("Brightside Candle Co.", "Rita Moreno", "wholesale@brightside.example", 7),
    ("Pacific Paper Goods", "Ken Ito", "trade@pacificpaper.example", 9),
]

# (category, name, sku, price, cost, threshold, supplier index)
CATALOG = [
    ("Kitchen", "Stoneware Mug — Sage", "KIT-MUG-SAG", "18.00", "6.40", 24, 0),
    ("Kitchen", "Stoneware Mug — Clay", "KIT-MUG-CLY", "18.00", "6.40", 24, 0),
    ("Kitchen", "Pour-Over Coffee Set", "KIT-POUR-01", "64.00", "27.50", 8, 0),
    ("Kitchen", "Serving Bowl, Large", "KIT-BOWL-LG", "48.00", "19.00", 10, 0),
    ("Kitchen", "Dinner Plate Set (4)", "KIT-PLT-4", "72.00", "30.00", 8, 0),
    ("Kitchen", "Olive Wood Spoon Set", "KIT-SPN-OLV", "28.00", "9.80", 15, 2),
    ("Kitchen", "Walnut Cutting Board", "KIT-BRD-WAL", "85.00", "38.00", 6, 2),
    ("Kitchen", "Linen Tea Towel (2)", "KIT-TWL-LIN", "22.00", "7.20", 20, 1),
    ("Home", "Hand-Poured Candle — Cedar", "HOM-CDL-CED", "34.00", "11.50", 18, 3),
    ("Home", "Hand-Poured Candle — Fig", "HOM-CDL-FIG", "34.00", "11.50", 18, 3),
    ("Home", "Travel Tin Candle", "HOM-CDL-TIN", "16.00", "5.10", 30, 3),
    ("Home", "Reed Diffuser — Vetiver", "HOM-DIF-VET", "42.00", "15.00", 10, 3),
    ("Home", "Wool Throw Blanket", "HOM-THR-WOL", "145.00", "62.00", 5, 1),
    ("Home", "Linen Cushion Cover", "HOM-CUS-LIN", "39.00", "13.00", 12, 1),
    ("Home", "Oak Wall Shelf", "HOM-SHF-OAK", "120.00", "54.00", 4, 2),
    ("Home", "Ceramic Bud Vase", "HOM-VAS-BUD", "26.00", "8.90", 15, 0),
    ("Home", "Woven Storage Basket", "HOM-BSK-WOV", "58.00", "22.00", 8, 1),
    ("Stationery", "Dot Grid Notebook A5", "STA-NB-A5", "19.00", "5.60", 30, 4),
    ("Stationery", "Weekly Desk Planner", "STA-PLN-WK", "24.00", "7.80", 20, 4),
    ("Stationery", "Letterpress Card Set", "STA-CRD-LP", "16.00", "4.90", 25, 4),
    ("Stationery", "Brass Pen", "STA-PEN-BRS", "48.00", "18.50", 10, 4),
    ("Stationery", "Kraft Gift Wrap Roll", "STA-WRP-KFT", "12.00", "3.20", 30, 4),
    ("Stationery", "Desk Organizer, Oak", "STA-ORG-OAK", "68.00", "29.00", 6, 2),
    ("Bath", "Cotton Waffle Towel", "BTH-TWL-WAF", "36.00", "12.40", 16, 1),
    ("Bath", "Bath Mat, Organic Cotton", "BTH-MAT-ORG", "44.00", "16.00", 10, 1),
    ("Bath", "Soap Dish, Speckled", "BTH-SPD-SPK", "15.00", "4.80", 20, 0),
    ("Bath", "Bar Soap — Oat & Honey", "BTH-SOP-OAT", "9.00", "2.70", 40, 3),
    ("Bath", "Bar Soap — Rosemary", "BTH-SOP-ROS", "9.00", "2.70", 40, 3),
]

CUSTOMERS = [
    ("Olivia Chen", "olivia.chen@example.com"),
    ("Marcus Hill", "marcus.hill@example.com"),
    ("Sofia Rossi", "sofia.rossi@example.com"),
    ("Noah Patel", "noah.patel@example.com"),
    ("Grace Kim", "grace.kim@example.com"),
    ("Liam O'Brien", "liam.obrien@example.com"),
    ("Ava Johnson", "ava.johnson@example.com"),
    ("Ethan Nakamura", "ethan.n@example.com"),
    ("Harbor Street Café", "orders@harborcafe.example"),
    ("Willow Interiors", "studio@willowinteriors.example"),
    ("Isabella Duarte", "isa.duarte@example.com"),
    ("James Whitfield", "jwhitfield@example.com"),
]


@contextmanager
def frozen_clock(start: datetime) -> Iterator[list[datetime]]:
    """Patch ``timezone.now`` so seeded rows get historical timestamps."""
    state = [start]
    with mock.patch("django.utils.timezone.now", side_effect=lambda: state[0]):
        yield state


class Command(BaseCommand):
    help = "Create the StockSync demo organization with sample data."

    def add_arguments(self, parser: Any) -> None:
        parser.add_argument("--reset", action="store_true", help="Delete and recreate the demo org")

    def handle(self, *args: Any, **options: Any) -> None:
        existing = Organization.objects.filter(slug=DEMO_SLUG).first()
        if existing and not options["reset"]:
            self.stdout.write("Demo organization already exists (use --reset to recreate).")
            return
        if existing:
            self._delete(existing)
        self._seed()
        self.stdout.write(self.style.SUCCESS("Demo organization ready."))
        for email, _, role in DEMO_USERS:
            self.stdout.write(f"  {role:<8} {email}  /  {DEMO_PASSWORD}")

    @transaction.atomic
    def _delete(self, org: Organization) -> None:
        # Ledger and audit tables reject DELETE via trigger; lift the guard
        # only for this transaction while removing the demo tenant.
        with connection.cursor() as cur:
            cur.execute(
                "ALTER TABLE inventory_inventorymovement DISABLE TRIGGER inventory_movement_immutable"
            )
            cur.execute("ALTER TABLE audit_auditlog DISABLE TRIGGER audit_log_immutable")
            from apps.audit.models import AuditLog
            from apps.inventory.models import InventoryMovement
            from apps.orders.models import Order
            from apps.purchasing.models import GoodsReceipt, PurchaseOrder

            InventoryMovement.objects.filter(organization=org)._raw_delete(connection.alias)  # type: ignore[attr-defined]
            AuditLog.objects.filter(organization=org)._raw_delete(connection.alias)  # type: ignore[attr-defined]
            Order.objects.filter(organization=org).delete()
            GoodsReceipt.objects.filter(organization=org).delete()
            PurchaseOrder.objects.filter(organization=org).delete()
            User.objects.filter(organization=org).delete()
            org.delete()
            cur.execute("ALTER TABLE inventory_inventorymovement ENABLE TRIGGER inventory_movement_immutable")
            cur.execute("ALTER TABLE audit_auditlog ENABLE TRIGGER audit_log_immutable")

    @transaction.atomic
    def _seed(self) -> None:
        rng = random.Random(2026)
        now = timezone.now()
        start = (now - timedelta(days=120)).replace(hour=9, minute=0, second=0, microsecond=0)

        with frozen_clock(start) as clock:
            org = Organization.objects.create(
                name="Juniper Goods Co.",
                slug=DEMO_SLUG,
                currency="USD",
                timezone="America/Los_Angeles",
                email="hello@junipergoods.example",
                phone="+1 (503) 555-0142",
                address="1180 NW Everett St\nPortland, OR 97209",
                default_low_stock_threshold=10,
                onboarding_completed=True,
                is_demo=True,
            )
            users = [
                User.objects.create_user(
                    email=email, password=DEMO_PASSWORD, full_name=name, role=role, organization=org
                )
                for email, name, role in DEMO_USERS
            ]
            owner, manager, staff = users
            audit.record(
                organization_id=org.id,
                actor=owner,
                action="organization.created",
                entity_type="organization",
                entity_id=org.id,
                summary="Organization Juniper Goods Co. registered",
            )

            suppliers = [
                Supplier.objects.create(
                    organization=org,
                    name=name,
                    contact_name=contact,
                    email=email,
                    lead_time_days=lead,
                    phone=f"+1 (555) 01{i:02d}-{rng.randint(1000, 9999)}",
                )
                for i, (name, contact, email, lead) in enumerate(SUPPLIERS)
            ]
            categories = {
                name: Category.objects.create(organization=org, name=name)
                for name in sorted({row[0] for row in CATALOG})
            }
            products: list[Product] = []
            for cat, name, sku, price, cost, threshold, sup in CATALOG:
                product = Product.objects.create(
                    organization=org,
                    category=categories[cat],
                    name=name,
                    sku=sku,
                    barcode=f"0{rng.randint(10**10, 10**11 - 1)}",
                    description=f"{name}, supplied by {suppliers[sup].name.rstrip('.')}.",
                    unit_price=Decimal(price),
                    unit_cost=Decimal(cost),
                    low_stock_threshold=threshold,
                )
                SupplierProduct.objects.create(
                    supplier=suppliers[sup],
                    product=product,
                    supplier_sku=f"{suppliers[sup].name[:3].upper()}-{rng.randint(100, 999)}",
                    unit_cost=Decimal(cost),
                    is_preferred=True,
                )
                products.append(product)

            # Opening stock arrives through fully received purchase orders.
            by_supplier: dict[int, list[Product]] = {}
            for product, row in zip(products, CATALOG, strict=True):
                by_supplier.setdefault(row[6], []).append(product)
            for sup_idx, items in by_supplier.items():
                po = po_services.create_purchase_order(
                    organization_id=org.id,
                    user=manager,
                    supplier_id=suppliers[sup_idx].id,
                    lines=[
                        {
                            "product_id": p.id,
                            "quantity_ordered": p.low_stock_threshold * rng.randint(4, 7),
                            "unit_cost": p.unit_cost,
                        }
                        for p in items
                    ],
                    notes="Opening stock",
                )
                po_services.mark_ordered(organization_id=org.id, po_id=po.id, user=manager)
                clock[0] += timedelta(hours=2)
                po_services.receive_goods(
                    organization_id=org.id,
                    po_id=po.id,
                    user=staff,
                    lines=[{"item_id": i.id, "quantity": i.quantity_ordered} for i in po.items.all()],
                    note="Opening stock delivery",
                )

            # Sales history: popularity weights make a few products best sellers.
            weights = [rng.uniform(0.3, 3.0) for _ in products]
            for idx in (0, 8, 17, 26):
                weights[idx] *= 3

            # Build one chronological timeline so every ledger row's running
            # balance matches its timestamp order.
            events: list[tuple[datetime, str]] = []
            day = start + timedelta(days=1)
            while day < now:
                count = rng.randint(1, 5) + (2 if day.weekday() >= 4 else 0)
                for _ in range(count):
                    t = day.replace(hour=rng.randint(9, 18), minute=rng.randint(0, 59))
                    if t < now - timedelta(hours=3):
                        events.append((t, "order"))
                if day.day in (1, 15) and day < now - timedelta(days=24):
                    events.append((day.replace(hour=7), "restock"))
                day += timedelta(days=1)
            events += [
                (now - timedelta(days=6, hours=3), "adjustments"),
                (now - timedelta(days=4), "po_open"),
                (now - timedelta(days=1), "po_partial"),
                (now - timedelta(hours=20), "po_ordered"),
                (now - timedelta(hours=5), "zero_count"),
                (now - timedelta(hours=2), "po_draft"),
            ]
            events.sort(key=lambda e: e[0])

            state: dict[str, Any] = {}
            last = clock[0]
            for at, kind in events:
                clock[0] = max(at, last + timedelta(minutes=12))
                if kind == "order":
                    self._place_order(org, staff, products, weights, rng, clock, now)
                elif kind == "restock":
                    self._restock(org, manager, staff, suppliers, by_supplier, clock)
                elif kind == "adjustments":
                    for product, delta, reason, note in [
                        (products[3], -1, "damaged", "Chipped rim found during shelf check"),
                        (products[26], -3, "expired", "Old batch past best-by"),
                        (products[9], 2, "found", "Two units found in back room"),
                    ]:
                        self._adjust(org, manager, product, reason, note, delta=delta)
                        clock[0] += timedelta(minutes=2)
                elif kind == "zero_count":
                    target = Product.objects.get(pk=products[14].pk)
                    if target.on_hand > 0 and target.reserved == 0:
                        self._adjust(
                            org,
                            manager,
                            target,
                            "cycle_count",
                            "Counted zero on floor and in storage",
                            count=0,
                        )
                elif kind == "po_open":
                    po = po_services.create_purchase_order(
                        organization_id=org.id,
                        user=manager,
                        supplier_id=suppliers[3].id,
                        lines=[
                            {"product_id": p.id, "quantity_ordered": 48, "unit_cost": p.unit_cost}
                            for p in by_supplier[3][:3]
                        ],
                        expected_date=(now + timedelta(days=3)).date(),
                        notes="Holiday candle restock",
                    )
                    po_services.mark_ordered(organization_id=org.id, po_id=po.id, user=manager)
                    state["open_po"] = po
                elif kind == "po_partial":
                    po = state["open_po"]
                    first = po.items.order_by("id").first()
                    po_services.receive_goods(
                        organization_id=org.id,
                        po_id=po.id,
                        user=staff,
                        lines=[{"item_id": first.id, "quantity": 24}],
                        note="First pallet; remainder backordered",
                    )
                elif kind == "po_ordered":
                    po = po_services.create_purchase_order(
                        organization_id=org.id,
                        user=manager,
                        supplier_id=suppliers[1].id,
                        lines=[
                            {"product_id": p.id, "quantity_ordered": 20, "unit_cost": p.unit_cost}
                            for p in by_supplier[1][:4]
                        ],
                        expected_date=(now + timedelta(days=9)).date(),
                    )
                    po_services.mark_ordered(organization_id=org.id, po_id=po.id, user=manager)
                elif kind == "po_draft":
                    po_services.create_purchase_order(
                        organization_id=org.id,
                        user=manager,
                        supplier_id=suppliers[4].id,
                        lines=[
                            {"product_id": p.id, "quantity_ordered": 60, "unit_cost": p.unit_cost}
                            for p in by_supplier[4][:2]
                        ],
                        notes="Draft: confirm quantities with Ken before sending",
                    )
                last = clock[0]

    def _adjust(
        self,
        org: Organization,
        user: User,
        product: Product,
        reason: str,
        note: str,
        delta: int | None = None,
        count: int | None = None,
    ) -> None:
        fresh = Product.objects.get(pk=product.pk)
        if delta is not None and fresh.on_hand + delta < fresh.reserved:
            return
        movement = adjust_stock(
            organization_id=org.id,
            product_id=product.id,
            user=user,
            reason=reason,
            note=note,
            delta=delta,
            counted_quantity=count,
        )
        audit.record(
            organization_id=org.id,
            actor=user,
            action="stock.adjusted",
            entity_type="product",
            entity_id=product.id,
            summary=f"Adjusted {product.sku} by {movement.on_hand_delta:+d} ({reason})",
            metadata={"delta": movement.on_hand_delta, "reason": reason, "note": note},
        )

    def _place_order(
        self,
        org: Organization,
        user: User,
        products: list[Product],
        weights: list[float],
        rng: random.Random,
        clock: list[datetime],
        now: datetime,
    ) -> None:
        picks = {p.id: p for p in rng.choices(products, weights=weights, k=rng.randint(1, 4))}
        lines = []
        for pid in picks:
            fresh = Product.objects.get(pk=pid)
            qty = min(rng.choice([1, 1, 1, 2, 2, 3, 4]), fresh.on_hand - fresh.reserved)
            if qty > 0:
                lines.append(order_services.LineInput(pid, qty))
        if not lines:
            return
        name, email = rng.choice(CUSTOMERS)
        order = order_services.create_order(
            organization_id=org.id,
            user=user,
            customer={"customer_name": name, "customer_email": email},
            lines=lines,
            tax_rate=Decimal("0") if "example.com" not in email else Decimal("8.25"),
        )
        age = now - clock[0]
        roll = rng.random()
        if age < timedelta(days=2) and roll < 0.5:
            return  # leave recent orders pending
        clock[0] += timedelta(minutes=3)
        if roll < 0.06:
            canceller = User.objects.get(organization=org, role=Role.MANAGER)
            order_services.cancel_order(
                organization_id=org.id, order_id=order.id, user=canceller, reason="Customer changed mind"
            )
            return
        order_services.confirm_order(organization_id=org.id, order_id=order.id, user=user)
        if age < timedelta(days=3) and roll < 0.7:
            return  # some recent orders stay confirmed, awaiting shipment
        clock[0] += timedelta(minutes=5)
        order_services.fulfill_order(organization_id=org.id, order_id=order.id, user=user)

    def _restock(
        self,
        org: Organization,
        manager: User,
        staff: User,
        suppliers: list[Supplier],
        by_supplier: dict[int, list[Product]],
        clock: list[datetime],
    ) -> None:
        for sup_idx, items in by_supplier.items():
            fresh = [Product.objects.get(pk=p.pk) for p in items]
            low = [p for p in fresh if p.on_hand - p.reserved <= p.low_stock_threshold * 2]
            if not low:
                continue
            po = po_services.create_purchase_order(
                organization_id=org.id,
                user=manager,
                supplier_id=suppliers[sup_idx].id,
                lines=[
                    {
                        "product_id": p.id,
                        "quantity_ordered": p.low_stock_threshold * 3,
                        "unit_cost": p.unit_cost,
                    }
                    for p in low
                ],
                expected_date=(clock[0] + timedelta(days=suppliers[sup_idx].lead_time_days)).date(),
            )
            po_services.mark_ordered(organization_id=org.id, po_id=po.id, user=manager)
            clock[0] += timedelta(minutes=20)
            po_services.receive_goods(
                organization_id=org.id,
                po_id=po.id,
                user=staff,
                lines=[{"item_id": i.id, "quantity": i.quantity_ordered} for i in po.items.all()],
            )
            clock[0] += timedelta(minutes=5)

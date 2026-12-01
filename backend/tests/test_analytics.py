from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest
from django.core.management import call_command
from django.db.models import Sum
from django.utils import timezone

from apps.accounts.models import Organization
from apps.inventory.models import InventoryMovement, Product
from apps.orders.models import Order

from .conftest import make_product, order_payload

pytestmark = pytest.mark.django_db


def _sell(client, *lines, fulfill=True):
    order = client.post("/api/orders", order_payload(*lines), format="json").data
    client.post(f"/api/orders/{order['id']}/confirm")
    if fulfill:
        client.post(f"/api/orders/{order['id']}/fulfill")
    return order


def test_overview_reflects_database_state(org, manager_client):
    a = make_product(org, stock=10, price="20.00", cost="8.00", threshold=3)
    b = make_product(org, stock=2, price="5.00", cost="1.50", threshold=5)
    make_product(org, stock=0, threshold=5)
    _sell(manager_client, (a, 4))
    _sell(manager_client, (b, 1), fulfill=False)

    data = manager_client.get("/api/analytics/overview").data
    inv = data["inventory"]
    assert Decimal(inv["cost_value"]) == Decimal("6") * Decimal("8.00") + 2 * Decimal("1.50")
    assert Decimal(inv["retail_value"]) == Decimal("6") * Decimal("20.00") + 2 * Decimal("5.00")
    assert inv["product_count"] == 3
    assert inv["low_stock"] == 1  # b: 1 available <= 5
    assert inv["out_of_stock"] == 1
    assert inv["units_reserved"] == 1
    sales = data["sales_30d"]
    assert Decimal(sales["revenue"]) == Decimal("80.00")
    assert Decimal(sales["cost"]) == Decimal("32.00")
    assert Decimal(sales["profit"]) == Decimal("48.00")
    assert sales["orders"] == 1 and sales["margin_percent"] == 60.0
    assert data["orders"] == {"pending": 0, "confirmed": 1}


def test_sales_trend_fills_gaps_and_matches_totals(org, manager_client):
    p = make_product(org, stock=50, price="10.00", cost="4.00")
    o1 = _sell(manager_client, (p, 2))
    o2 = _sell(manager_client, (p, 3))
    Order.objects.filter(pk=o1["id"]).update(fulfilled_at=timezone.now() - timedelta(days=3))

    today = timezone.now().date()
    res = manager_client.get(
        f"/api/analytics/sales?date_from={(today - timedelta(days=6)).isoformat()}&date_to={today.isoformat()}"
    )
    assert res.status_code == 200
    series = res.data["series"]
    assert len(series) == 7
    assert sum(Decimal(s["revenue"]) for s in series) == Decimal("50.00")
    assert sum(s["orders"] for s in series) == 2
    assert Decimal(res.data["totals"]["profit"]) == Decimal("30.00")
    assert o2["id"]

    weekly = manager_client.get("/api/analytics/sales?interval=week").data
    assert sum(Decimal(s["revenue"]) for s in weekly["series"]) == Decimal("50.00")


def test_sales_trend_validates_input(manager_client):
    assert manager_client.get("/api/analytics/sales?date_from=bad").status_code == 409
    assert (
        manager_client.get("/api/analytics/sales?date_from=2026-02-01&date_to=2026-01-01").status_code == 409
    )
    assert manager_client.get("/api/analytics/sales?interval=hour").status_code == 409


def test_top_products_and_stock_alerts(org, manager_client):
    hot = make_product(org, stock=100, price="3.00", cost="1.00", threshold=5)
    cold = make_product(org, stock=100, price="50.00", cost="20.00", threshold=5)
    low = make_product(org, stock=2, threshold=5)
    _sell(manager_client, (hot, 10), (cold, 1))
    _sell(manager_client, (hot, 5))
    top = manager_client.get("/api/analytics/top-products").data["results"]
    assert [r["product_id"] for r in top] == [hot.id, cold.id]
    assert top[0]["units"] == 15 and Decimal(top[0]["revenue"]) == Decimal("45.00")
    assert Decimal(top[0]["profit"]) == Decimal("30.00") and top[0]["orders"] == 2
    alerts = manager_client.get("/api/analytics/stock-alerts").data["results"]
    assert [a["id"] for a in alerts] == [low.id]


def test_cancelled_and_pending_orders_excluded_from_revenue(org, manager_client):
    p = make_product(org, stock=10, price="10.00", cost="5.00")
    pending = manager_client.post("/api/orders", order_payload((p, 1)), format="json").data
    cancelled = manager_client.post("/api/orders", order_payload((p, 1)), format="json").data
    manager_client.post(f"/api/orders/{cancelled['id']}/cancel")
    assert pending["status"] == "pending"
    assert Decimal(manager_client.get("/api/analytics/overview").data["sales_30d"]["revenue"]) == 0


def test_seed_demo_is_consistent(django_db_blocker):
    call_command("seed_demo", "--reset")
    org = Organization.objects.get(slug="demo-juniper-goods")
    for product in Product.objects.filter(organization=org):
        totals = InventoryMovement.objects.filter(product=product).aggregate(
            on_hand=Sum("on_hand_delta"), reserved=Sum("reserved_delta")
        )
        assert totals["on_hand"] == product.on_hand, product.sku
        assert (totals["reserved"] or 0) == product.reserved, product.sku
    open_reserved = sum(
        i.quantity
        for o in Order.objects.filter(organization=org, status__in=["pending", "confirmed"])
        for i in o.items.all()
    )
    assert open_reserved == Product.objects.filter(organization=org).aggregate(r=Sum("reserved"))["r"]
    assert Order.objects.filter(organization=org, status="fulfilled").count() > 100

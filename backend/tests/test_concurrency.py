"""Real concurrent transactions against PostgreSQL.

These tests use ``transaction=True`` so each thread opens its own database
connection and commits for real; row locks and unique indexes are exercised
exactly as in production.
"""

from __future__ import annotations

import threading
from collections import Counter
from collections.abc import Callable
from typing import Any

import pytest
from django.db import connection

from apps.accounts.models import Role
from apps.inventory.models import InventoryMovement
from apps.orders.models import Order

from .conftest import client_for, make_org, make_product, make_user, order_payload

pytestmark = [pytest.mark.django_db(transaction=True), pytest.mark.concurrency]


def run_concurrently(n: int, fn: Callable[[int], Any]) -> list[Any]:
    """Start ``n`` threads that call ``fn`` at the same instant."""
    barrier = threading.Barrier(n)
    results: list[Any] = [None] * n
    errors: list[BaseException] = []

    def worker(i: int) -> None:
        try:
            barrier.wait(timeout=10)
            results[i] = fn(i)
        except BaseException as exc:  # pragma: no cover - surfaced below
            errors.append(exc)
        finally:
            connection.close()

    threads = [threading.Thread(target=worker, args=(i,)) for i in range(n)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=60)
    assert not errors, errors
    return results


def test_two_customers_racing_for_the_last_unit():
    org = make_org()
    users = [make_user(org, Role.STAFF) for _ in range(2)]
    product = make_product(org, stock=1)

    statuses = run_concurrently(
        2,
        lambda i: (
            client_for(users[i]).post("/api/orders", order_payload((product, 1)), format="json").status_code
        ),
    )

    assert sorted(statuses) == [201, 409]
    product.refresh_from_db()
    assert (product.on_hand, product.reserved) == (1, 1)
    assert Order.objects.count() == 1


def test_many_concurrent_orders_never_oversell():
    org = make_org()
    users = [make_user(org, Role.STAFF) for _ in range(12)]
    product = make_product(org, stock=5)

    statuses = run_concurrently(
        12,
        lambda i: (
            client_for(users[i]).post("/api/orders", order_payload((product, 1)), format="json").status_code
        ),
    )

    assert Counter(statuses) == {201: 5, 409: 7}
    product.refresh_from_db()
    assert product.reserved == 5 and product.on_hand == 5
    assert InventoryMovement.objects.filter(product=product, movement_type="reserve").count() == 5


def test_concurrent_multi_line_orders_in_opposite_order_do_not_deadlock():
    org = make_org()
    users = [make_user(org, Role.STAFF) for _ in range(6)]
    a = make_product(org, stock=100)
    b = make_product(org, stock=100)

    def place(i: int) -> int:
        lines = ((a, 1), (b, 1)) if i % 2 else ((b, 1), (a, 1))
        return client_for(users[i]).post("/api/orders", order_payload(*lines), format="json").status_code

    assert run_concurrently(6, place) == [201] * 6
    a.refresh_from_db()
    b.refresh_from_db()
    assert a.reserved == b.reserved == 6


def test_concurrent_duplicate_requests_with_same_idempotency_key_create_one_order():
    org = make_org()
    user = make_user(org, Role.STAFF)
    product = make_product(org, stock=10)
    payload = order_payload((product, 2))

    responses = run_concurrently(
        5,
        lambda i: client_for(user).post(
            "/api/orders", payload, format="json", HTTP_IDEMPOTENCY_KEY="double-click-123"
        ),
    )

    assert {r.status_code for r in responses} == {201}
    assert len({r.data["id"] for r in responses}) == 1
    assert sum(1 for r in responses if r.get("Idempotent-Replayed") == "true") == 4
    product.refresh_from_db()
    assert product.reserved == 2
    assert Order.objects.count() == 1


def test_concurrent_fulfill_and_cancel_apply_exactly_one():
    org = make_org()
    manager = make_user(org, Role.MANAGER)
    product = make_product(org, stock=3)
    client = client_for(manager)
    order = client.post("/api/orders", order_payload((product, 3)), format="json").data
    client.post(f"/api/orders/{order['id']}/confirm")

    actions = ["fulfill", "cancel"]
    responses = run_concurrently(
        2, lambda i: client_for(manager).post(f"/api/orders/{order['id']}/{actions[i]}")
    )

    codes = sorted(r.status_code for r in responses)
    assert codes == [200, 409]
    product.refresh_from_db()
    final = Order.objects.get(pk=order["id"]).status
    if final == "fulfilled":
        assert (product.on_hand, product.reserved, product.sold) == (0, 0, 3)
    else:
        assert (product.on_hand, product.reserved, product.sold) == (3, 0, 0)


def test_concurrent_receipts_cannot_over_receive():
    from apps.purchasing import services
    from apps.purchasing.models import PurchaseOrder, Supplier

    org = make_org()
    staff = make_user(org, Role.STAFF)
    manager = make_user(org, Role.MANAGER)
    product = make_product(org, stock=0)
    supplier = Supplier.objects.create(organization=org, name="S")
    po = services.create_purchase_order(
        organization_id=org.id,
        user=manager,
        supplier_id=supplier.id,
        lines=[{"product_id": product.id, "quantity_ordered": 10, "unit_cost": "2.00"}],
    )
    services.mark_ordered(organization_id=org.id, po_id=po.id, user=manager)
    item = po.items.get()

    responses = run_concurrently(
        3,
        lambda i: client_for(staff).post(
            f"/api/purchase-orders/{po.id}/receive",
            {"items": [{"item_id": item.id, "quantity": 6}]},
            format="json",
        ),
    )

    assert sorted(r.status_code for r in responses) == [201, 409, 409]
    product.refresh_from_db()
    item.refresh_from_db()
    assert product.on_hand == 6 and item.quantity_received == 6
    assert PurchaseOrder.objects.get(pk=po.id).status == "partially_received"

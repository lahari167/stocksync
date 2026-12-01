from __future__ import annotations

from decimal import Decimal

import pytest

from apps.inventory.models import InventoryMovement, Product
from apps.orders.models import Order

from .conftest import make_product, order_payload

pytestmark = pytest.mark.django_db


def _stock(product: Product) -> tuple[int, int, int]:
    product.refresh_from_db()
    return product.on_hand, product.reserved, product.sold


def test_create_order_reserves_stock_and_computes_totals(org, staff_client):
    mug = make_product(org, stock=10, price="18.00", cost="6.40")
    bowl = make_product(org, stock=4, price="48.00", cost="19.00")

    res = staff_client.post("/api/orders", order_payload((mug, 3), (bowl, 1), tax_rate="8.25"), format="json")

    assert res.status_code == 201, res.data
    body = res.data
    assert body["status"] == "pending"
    assert body["reference"].startswith("SO-")
    assert Decimal(body["subtotal"]) == Decimal("102.00")
    assert Decimal(body["tax_amount"]) == Decimal("8.42")  # 102 * 8.25% = 8.415 -> 8.42
    assert Decimal(body["total"]) == Decimal("110.42")
    assert Decimal(body["total_cost"]) == Decimal("38.20")
    assert _stock(mug) == (10, 3, 0)
    assert _stock(bowl) == (4, 1, 0)
    reserve = InventoryMovement.objects.filter(product=mug, movement_type="reserve").get()
    assert reserve.reserved_delta == 3 and reserve.reference_label == body["reference"]


def test_order_numbers_are_sequential_per_org(org, staff_client):
    p = make_product(org, stock=10)
    first = staff_client.post("/api/orders", order_payload((p, 1)), format="json").data["number"]
    second = staff_client.post("/api/orders", order_payload((p, 1)), format="json").data["number"]
    assert second == first + 1


def test_insufficient_stock_rejects_whole_order(org, staff_client):
    a = make_product(org, stock=5)
    b = make_product(org, stock=1)

    res = staff_client.post("/api/orders", order_payload((a, 2), (b, 2)), format="json")

    assert res.status_code == 409
    assert res.data["error"]["code"] == "insufficient_stock"
    shortages = res.data["error"]["details"]["shortages"]
    assert [s["product_id"] for s in shortages] == [b.id]
    assert _stock(a) == (5, 0, 0), "nothing may be reserved when any line fails"
    assert Order.objects.count() == 0


def test_reserved_stock_is_not_available_to_other_orders(org, staff_client):
    p = make_product(org, stock=3)
    assert staff_client.post("/api/orders", order_payload((p, 2)), format="json").status_code == 201
    res = staff_client.post("/api/orders", order_payload((p, 2)), format="json")
    assert res.status_code == 409
    assert res.data["error"]["details"]["shortages"][0]["available"] == 1


def test_duplicate_lines_are_merged(org, staff_client):
    p = make_product(org, stock=10)
    res = staff_client.post(
        "/api/orders",
        {
            "customer_name": "A",
            "items": [{"product_id": p.id, "quantity": 2}, {"product_id": p.id, "quantity": 3}],
        },
        format="json",
    )
    assert res.status_code == 201
    assert len(res.data["items"]) == 1 and res.data["items"][0]["quantity"] == 5
    assert _stock(p) == (10, 5, 0)


def test_full_lifecycle_confirm_then_fulfill(org, staff_client):
    p = make_product(org, stock=10)
    order = staff_client.post("/api/orders", order_payload((p, 4)), format="json").data

    confirmed = staff_client.post(f"/api/orders/{order['id']}/confirm")
    assert confirmed.status_code == 200 and confirmed.data["status"] == "confirmed"
    assert confirmed.data["confirmed_at"] is not None
    assert _stock(p) == (10, 4, 0)

    fulfilled = staff_client.post(f"/api/orders/{order['id']}/fulfill")
    assert fulfilled.status_code == 200 and fulfilled.data["status"] == "fulfilled"
    assert _stock(p) == (6, 0, 4)
    sale = InventoryMovement.objects.get(product=p, movement_type="sale")
    assert (sale.on_hand_delta, sale.reserved_delta, sale.on_hand_after) == (-4, -4, 6)


@pytest.mark.parametrize("confirm_first", [False, True])
def test_cancel_restores_reserved_stock(org, manager_client, confirm_first):
    p = make_product(org, stock=5)
    order = manager_client.post("/api/orders", order_payload((p, 5)), format="json").data
    if confirm_first:
        manager_client.post(f"/api/orders/{order['id']}/confirm")
    assert _stock(p) == (5, 5, 0)

    res = manager_client.post(
        f"/api/orders/{order['id']}/cancel", {"reason": "Customer request"}, format="json"
    )

    assert res.status_code == 200 and res.data["status"] == "cancelled"
    assert res.data["cancel_reason"] == "Customer request"
    assert _stock(p) == (5, 0, 0)
    assert InventoryMovement.objects.filter(product=p, movement_type="release").count() == 1


def test_fulfill_from_pending_is_an_invalid_transition(org, staff_client):
    p = make_product(org, stock=5)
    order = staff_client.post("/api/orders", order_payload((p, 1)), format="json").data
    res = staff_client.post(f"/api/orders/{order['id']}/fulfill")
    assert res.status_code == 409
    assert res.data["error"]["code"] == "invalid_transition"
    assert res.data["error"]["details"] == {"from": "pending", "to": "fulfilled"}
    assert _stock(p) == (5, 1, 0)


@pytest.mark.parametrize(
    ("setup", "action"),
    [
        (["confirm", "fulfill"], "cancel"),
        (["confirm", "fulfill"], "confirm"),
        (["cancel"], "confirm"),
        (["cancel"], "fulfill"),
    ],
)
def test_terminal_states_reject_transitions(org, manager_client, setup, action):
    p = make_product(org, stock=5)
    order = manager_client.post("/api/orders", order_payload((p, 2)), format="json").data
    for step in setup:
        assert manager_client.post(f"/api/orders/{order['id']}/{step}").status_code == 200
    before = _stock(p)
    res = manager_client.post(f"/api/orders/{order['id']}/{action}")
    assert res.status_code == 409
    assert res.data["error"]["code"] == "invalid_transition"
    assert _stock(p) == before


@pytest.mark.parametrize("action", ["confirm", "cancel"])
def test_repeated_transition_is_idempotent(org, manager_client, action):
    p = make_product(org, stock=5)
    order = manager_client.post("/api/orders", order_payload((p, 2)), format="json").data
    first = manager_client.post(f"/api/orders/{order['id']}/{action}")
    after_first = _stock(p)
    movements = InventoryMovement.objects.count()
    second = manager_client.post(f"/api/orders/{order['id']}/{action}")
    assert first.status_code == second.status_code == 200
    assert second.data["status"] == first.data["status"]
    assert _stock(p) == after_first
    assert InventoryMovement.objects.count() == movements


def test_double_fulfill_does_not_double_ship(org, staff_client):
    p = make_product(org, stock=5)
    order = staff_client.post("/api/orders", order_payload((p, 2)), format="json").data
    staff_client.post(f"/api/orders/{order['id']}/confirm")
    staff_client.post(f"/api/orders/{order['id']}/fulfill")
    again = staff_client.post(f"/api/orders/{order['id']}/fulfill")
    assert again.status_code == 200
    assert _stock(p) == (3, 0, 2)


def test_idempotency_key_replays_order_creation(org, staff_client):
    p = make_product(org, stock=10)
    payload = order_payload((p, 2))

    first = staff_client.post("/api/orders", payload, format="json", HTTP_IDEMPOTENCY_KEY="order-abc-1")
    second = staff_client.post("/api/orders", payload, format="json", HTTP_IDEMPOTENCY_KEY="order-abc-1")

    assert first.status_code == second.status_code == 201
    assert second["Idempotent-Replayed"] == "true"
    assert first.data["id"] == second.data["id"]
    assert Order.objects.count() == 1
    assert _stock(p) == (10, 2, 0)


def test_idempotency_key_reused_with_different_payload_is_rejected(org, staff_client):
    p = make_product(org, stock=10)
    staff_client.post("/api/orders", order_payload((p, 1)), format="json", HTTP_IDEMPOTENCY_KEY="k-1")
    res = staff_client.post("/api/orders", order_payload((p, 3)), format="json", HTTP_IDEMPOTENCY_KEY="k-1")
    assert res.status_code == 422
    assert res.data["error"]["code"] == "idempotency_key_reused"
    assert Order.objects.count() == 1


def test_failed_request_releases_idempotency_key(org, staff_client):
    p = make_product(org, stock=1)
    payload = order_payload((p, 2))
    failed = staff_client.post("/api/orders", payload, format="json", HTTP_IDEMPOTENCY_KEY="retry-me")
    assert failed.status_code == 409
    from apps.inventory.services import adjust_stock

    adjust_stock(organization_id=org.id, product_id=p.id, user=None, reason="found", delta=5)
    retried = staff_client.post("/api/orders", payload, format="json", HTTP_IDEMPOTENCY_KEY="retry-me")
    assert retried.status_code == 201


def test_archived_products_cannot_be_ordered(org, manager_client):
    p = make_product(org, stock=5)
    manager_client.post(f"/api/products/{p.id}/archive")
    res = manager_client.post("/api/orders", order_payload((p, 1)), format="json")
    assert res.status_code == 409 and res.data["error"]["code"] == "product_archived"


def test_order_validation_errors_use_error_envelope(staff_client):
    res = staff_client.post("/api/orders", {"customer_name": "", "items": []}, format="json")
    assert res.status_code == 400
    assert res.data["error"]["code"] == "validation_error"
    assert "customer_name" in res.data["error"]["details"]


def test_custom_unit_price_override_and_list_annotations(org, staff_client):
    p = make_product(org, stock=10, price="20.00")
    res = staff_client.post(
        "/api/orders",
        {"customer_name": "Wholesale", "items": [{"product_id": p.id, "quantity": 3, "unit_price": "15.50"}]},
        format="json",
    )
    assert Decimal(res.data["subtotal"]) == Decimal("46.50")
    listing = staff_client.get("/api/orders?status=pending").data
    assert listing["count"] == 1
    assert listing["results"][0]["item_count"] == 1 and listing["results"][0]["unit_count"] == 3


def test_order_list_query_count_is_constant(org, staff_client, django_assert_max_num_queries):
    p = make_product(org, stock=100)
    for _ in range(15):
        staff_client.post("/api/orders", order_payload((p, 1)), format="json")
    with django_assert_max_num_queries(6):
        res = staff_client.get("/api/orders?page_size=50")
    assert res.data["count"] == 15


def test_orders_are_searchable_by_reference_number_and_customer(org, staff_client):
    p = make_product(org, stock=5)
    order = staff_client.post("/api/orders", order_payload((p, 1)), format="json").data
    for term in (order["reference"], str(order["number"]), "olivia"):
        assert staff_client.get(f"/api/orders?search={term}").data["count"] == 1, term
    assert staff_client.get("/api/orders?search=nobody").data["count"] == 0

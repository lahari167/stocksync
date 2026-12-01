from __future__ import annotations

from decimal import Decimal

import pytest

from apps.audit.models import AuditLog
from apps.inventory.models import InventoryMovement
from apps.purchasing.models import PurchaseOrder, SupplierProduct

from .conftest import make_product

pytestmark = pytest.mark.django_db


def _create_po(client, supplier, *lines):
    res = client.post(
        "/api/purchase-orders",
        {
            "supplier_id": supplier.id,
            "expected_date": "2026-12-20",
            "items": [{"product_id": p.id, "quantity_ordered": q, "unit_cost": cost} for p, q, cost in lines],
        },
        format="json",
    )
    assert res.status_code == 201, res.data
    return res.data


def test_supplier_crud_and_aggregates(org, manager_client):
    res = manager_client.post(
        "/api/suppliers",
        {"name": "Northfield Textiles", "email": "sales@nf.example", "lead_time_days": 14},
        format="json",
    )
    assert res.status_code == 201
    dup = manager_client.post("/api/suppliers", {"name": "northfield textiles"}, format="json")
    assert dup.status_code == 400
    patched = manager_client.patch(f"/api/suppliers/{res.data['id']}", {"is_active": False}, format="json")
    assert patched.data["is_active"] is False
    assert manager_client.get("/api/suppliers?is_active=true").data["count"] == 0


def test_purchase_order_lifecycle_with_partial_receiving(org, manager_client, staff_client, supplier):
    a = make_product(org, stock=2)
    b = make_product(org, stock=0)
    po = _create_po(manager_client, supplier, (a, 10, "4.25"), (b, 5, "9.10"))
    assert po["status"] == "draft" and po["reference"] == "PO-00001"
    assert Decimal(po["total_cost"]) == Decimal("88.00")
    assert SupplierProduct.objects.filter(supplier=supplier).count() == 2

    early = staff_client.post(
        f"/api/purchase-orders/{po['id']}/receive",
        {"items": [{"item_id": po["items"][0]["id"], "quantity": 1}]},
        format="json",
    )
    assert early.status_code == 409 and early.data["error"]["code"] == "invalid_transition"

    assert manager_client.post(f"/api/purchase-orders/{po['id']}/mark-ordered").data["status"] == "ordered"

    item_a, item_b = po["items"]
    partial = staff_client.post(
        f"/api/purchase-orders/{po['id']}/receive",
        {
            "note": "First pallet",
            "items": [{"item_id": item_a["id"], "quantity": 6}, {"item_id": item_b["id"], "quantity": 0}],
        },
        format="json",
    )
    assert partial.status_code == 201, partial.data
    assert partial.data["status"] == "partially_received"
    a.refresh_from_db()
    assert a.on_hand == 8
    receipt_move = InventoryMovement.objects.get(product=a, movement_type="receipt")
    assert receipt_move.unit_cost == Decimal("4.25") and receipt_move.reference_label == "PO-00001"

    rest = staff_client.post(
        f"/api/purchase-orders/{po['id']}/receive",
        {"items": [{"item_id": item_a["id"], "quantity": 4}, {"item_id": item_b["id"], "quantity": 5}]},
        format="json",
    )
    assert rest.data["status"] == "received" and rest.data["received_at"] is not None
    assert len(rest.data["receipts"]) == 2
    a.refresh_from_db()
    b.refresh_from_db()
    assert (a.on_hand, b.on_hand) == (12, 5)
    assert AuditLog.objects.filter(action="purchase_order.received").count() == 2

    after = staff_client.post(
        f"/api/purchase-orders/{po['id']}/receive",
        {"items": [{"item_id": item_a["id"], "quantity": 1}]},
        format="json",
    )
    assert after.status_code == 409


def test_over_receipt_rejected(org, manager_client, supplier):
    p = make_product(org)
    po = _create_po(manager_client, supplier, (p, 3, "1.00"))
    manager_client.post(f"/api/purchase-orders/{po['id']}/mark-ordered")
    res = manager_client.post(
        f"/api/purchase-orders/{po['id']}/receive",
        {"items": [{"item_id": po["items"][0]["id"], "quantity": 4}]},
        format="json",
    )
    assert res.status_code == 409 and res.data["error"]["code"] == "over_receipt"
    p.refresh_from_db()
    assert p.on_hand == 0


def test_receive_with_idempotency_key_is_applied_once(org, manager_client, supplier):
    p = make_product(org)
    po = _create_po(manager_client, supplier, (p, 10, "1.00"))
    manager_client.post(f"/api/purchase-orders/{po['id']}/mark-ordered")
    body = {"items": [{"item_id": po["items"][0]["id"], "quantity": 4}]}
    first = manager_client.post(
        f"/api/purchase-orders/{po['id']}/receive", body, format="json", HTTP_IDEMPOTENCY_KEY="rcv-1"
    )
    second = manager_client.post(
        f"/api/purchase-orders/{po['id']}/receive", body, format="json", HTTP_IDEMPOTENCY_KEY="rcv-1"
    )
    assert first.status_code == second.status_code == 201
    assert second["Idempotent-Replayed"] == "true"
    p.refresh_from_db()
    assert p.on_hand == 4


def test_receive_rejects_lines_from_other_purchase_orders(org, manager_client, supplier):
    p = make_product(org)
    po1 = _create_po(manager_client, supplier, (p, 5, "1.00"))
    po2 = _create_po(manager_client, supplier, (p, 5, "1.00"))
    manager_client.post(f"/api/purchase-orders/{po1['id']}/mark-ordered")
    res = manager_client.post(
        f"/api/purchase-orders/{po1['id']}/receive",
        {"items": [{"item_id": po2["items"][0]["id"], "quantity": 1}]},
        format="json",
    )
    assert res.status_code == 409 and res.data["error"]["code"] == "invalid_line"


def test_draft_edit_and_cancel_rules(org, manager_client, supplier):
    p = make_product(org)
    q = make_product(org)
    po = _create_po(manager_client, supplier, (p, 5, "1.00"))
    edited = manager_client.patch(
        f"/api/purchase-orders/{po['id']}",
        {"notes": "Rush", "items": [{"product_id": q.id, "quantity_ordered": 2, "unit_cost": "3.00"}]},
        format="json",
    )
    assert edited.status_code == 200
    assert edited.data["notes"] == "Rush" and edited.data["items"][0]["product"] == q.id
    assert Decimal(edited.data["total_cost"]) == Decimal("6.00")

    manager_client.post(f"/api/purchase-orders/{po['id']}/mark-ordered")
    locked = manager_client.patch(f"/api/purchase-orders/{po['id']}", {"notes": "x"}, format="json")
    assert locked.status_code == 409

    cancelled = manager_client.post(f"/api/purchase-orders/{po['id']}/cancel")
    assert cancelled.data["status"] == "cancelled"
    again = manager_client.post(f"/api/purchase-orders/{po['id']}/cancel")
    assert again.status_code == 200


def test_cannot_cancel_partially_received(org, manager_client, supplier):
    p = make_product(org)
    po = _create_po(manager_client, supplier, (p, 5, "1.00"))
    manager_client.post(f"/api/purchase-orders/{po['id']}/mark-ordered")
    manager_client.post(
        f"/api/purchase-orders/{po['id']}/receive",
        {"items": [{"item_id": po["items"][0]["id"], "quantity": 2}]},
        format="json",
    )
    res = manager_client.post(f"/api/purchase-orders/{po['id']}/cancel")
    assert res.status_code == 409


def test_supplier_history_aggregates(org, manager_client, supplier):
    p = make_product(org)
    po = _create_po(manager_client, supplier, (p, 5, "2.00"))
    manager_client.post(f"/api/purchase-orders/{po['id']}/mark-ordered")
    _create_po(manager_client, supplier, (p, 1, "2.00"))  # draft: not counted as purchased
    data = manager_client.get(f"/api/suppliers/{supplier.id}").data
    assert data["open_po_count"] == 2
    assert Decimal(data["total_purchased"]) == Decimal("10.00")
    assert data["product_count"] == 1
    history = manager_client.get(f"/api/purchase-orders?supplier={supplier.id}").data
    assert history["count"] == 2
    assert PurchaseOrder.objects.filter(supplier=supplier).count() == 2

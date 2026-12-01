from __future__ import annotations

import io

import pytest
from django.db import connection, transaction
from django.db.utils import IntegrityError

from apps.audit.models import AuditLog
from apps.inventory.models import Category, InventoryMovement, Product

from .conftest import make_org, make_product, order_payload

pytestmark = pytest.mark.django_db


def test_create_product_with_opening_stock_writes_ledger(org, manager_client):
    cat = Category.objects.create(organization=org, name="Kitchen")
    res = manager_client.post(
        "/api/products",
        {
            "name": "Stoneware Mug",
            "sku": "kit-mug-01",
            "barcode": "0123456789012",
            "category": cat.id,
            "unit_price": "18.00",
            "unit_cost": "6.40",
            "low_stock_threshold": 12,
            "initial_quantity": 40,
        },
        format="json",
    )
    assert res.status_code == 201, res.data
    assert res.data["sku"] == "KIT-MUG-01"
    assert res.data["on_hand"] == 40 and res.data["available"] == 40
    assert res.data["stock_status"] == "in_stock"
    assert res.data["stock_value"] == "256.00"
    assert res.data["category_name"] == "Kitchen"
    movement = InventoryMovement.objects.get(product_id=res.data["id"])
    assert (movement.movement_type, movement.on_hand_delta, movement.on_hand_after) == ("initial", 40, 40)


def test_sku_unique_per_org_but_reusable_across_orgs(org, manager_client):
    make_product(org, sku="DUP-1")
    other = make_org()
    make_product(other, sku="DUP-2")
    body = {"name": "x", "unit_price": "1.00", "unit_cost": "0.50"}
    dup = manager_client.post("/api/products", {**body, "sku": "dup-1"}, format="json")
    assert dup.status_code == 400 and "sku" in dup.data["error"]["details"]
    ok = manager_client.post("/api/products", {**body, "sku": "DUP-2"}, format="json")
    assert ok.status_code == 201


def test_update_never_touches_stock_columns(org, manager_client):
    p = make_product(org, stock=10)
    res = manager_client.patch(
        f"/api/products/{p.id}", {"name": "Renamed", "on_hand": 999, "reserved": 5}, format="json"
    )
    assert res.status_code == 200
    p.refresh_from_db()
    assert p.name == "Renamed" and p.on_hand == 10 and p.reserved == 0


def test_initial_quantity_cannot_be_set_on_update(org, manager_client):
    p = make_product(org, stock=1)
    res = manager_client.patch(f"/api/products/{p.id}", {"initial_quantity": 5}, format="json")
    assert res.status_code == 400


def test_negative_price_rejected(manager_client):
    res = manager_client.post(
        "/api/products", {"name": "x", "sku": "X", "unit_price": "-1", "unit_cost": "1"}, format="json"
    )
    assert res.status_code == 400


def test_adjustment_requires_reason_and_is_audited(org, manager_client, manager):
    p = make_product(org, stock=10)
    missing = manager_client.post(f"/api/products/{p.id}/adjust", {"delta": -2}, format="json")
    assert missing.status_code == 400

    res = manager_client.post(
        f"/api/products/{p.id}/adjust", {"delta": -2, "reason": "damaged", "note": "Dropped"}, format="json"
    )
    assert res.status_code == 201
    assert res.data["on_hand_after"] == 8 and res.data["reason"] == "damaged"
    log = AuditLog.objects.get(action="stock.adjusted")
    assert log.actor == manager and log.metadata["delta"] == -2


def test_other_reason_requires_note(org, manager_client):
    p = make_product(org, stock=10)
    res = manager_client.post(f"/api/products/{p.id}/adjust", {"delta": 1, "reason": "other"}, format="json")
    assert res.status_code == 400


def test_cycle_count_sets_absolute_quantity(org, manager_client):
    p = make_product(org, stock=10)
    res = manager_client.post(
        f"/api/products/{p.id}/adjust", {"counted_quantity": 7, "reason": "cycle_count"}, format="json"
    )
    assert res.data["on_hand_delta"] == -3
    p.refresh_from_db()
    assert p.on_hand == 7


def test_adjustment_cannot_make_stock_negative(org, manager_client):
    p = make_product(org, stock=2)
    res = manager_client.post(f"/api/products/{p.id}/adjust", {"delta": -3, "reason": "lost"}, format="json")
    assert res.status_code == 409 and res.data["error"]["code"] == "insufficient_stock"


def test_adjustment_cannot_drop_below_reserved(org, manager_client):
    p = make_product(org, stock=5)
    manager_client.post("/api/orders", order_payload((p, 4)), format="json")
    res = manager_client.post(f"/api/products/{p.id}/adjust", {"delta": -2, "reason": "lost"}, format="json")
    assert res.status_code == 409
    p.refresh_from_db()
    assert (p.on_hand, p.reserved) == (5, 4)


def test_database_constraints_block_negative_stock(org):
    p = make_product(org, stock=1)
    with pytest.raises(IntegrityError), transaction.atomic():
        Product.objects.filter(pk=p.pk).update(on_hand=-1)
    with pytest.raises(IntegrityError), transaction.atomic():
        Product.objects.filter(pk=p.pk).update(reserved=2)


def test_ledger_is_immutable_at_database_level(org):
    p = make_product(org, stock=3)
    movement = InventoryMovement.objects.get(product=p)
    with pytest.raises(ValueError):
        movement.save()
    with pytest.raises(IntegrityError), transaction.atomic(), connection.cursor() as cur:
        cur.execute("UPDATE inventory_inventorymovement SET on_hand_delta = 100 WHERE id = %s", [movement.id])
    with pytest.raises(IntegrityError), transaction.atomic(), connection.cursor() as cur:
        cur.execute("DELETE FROM inventory_inventorymovement WHERE id = %s", [movement.id])


def test_ledger_balances_match_product_state(org, manager_client):
    p = make_product(org, stock=20)
    manager_client.post(f"/api/products/{p.id}/adjust", {"delta": 5, "reason": "found"}, format="json")
    o1 = manager_client.post("/api/orders", order_payload((p, 4)), format="json").data
    o2 = manager_client.post("/api/orders", order_payload((p, 3)), format="json").data
    manager_client.post(f"/api/orders/{o1['id']}/confirm")
    manager_client.post(f"/api/orders/{o1['id']}/fulfill")
    manager_client.post(f"/api/orders/{o2['id']}/cancel")
    p.refresh_from_db()
    moves = InventoryMovement.objects.filter(product=p)
    assert sum(m.on_hand_delta for m in moves) == p.on_hand == 21
    assert sum(m.reserved_delta for m in moves) == p.reserved == 0
    history = manager_client.get(f"/api/products/{p.id}/movements").data
    assert history["count"] == moves.count()
    assert history["results"][0]["on_hand_after"] == 21


def test_archive_blocked_while_reserved_then_allowed(org, manager_client):
    p = make_product(org, stock=5)
    order = manager_client.post("/api/orders", order_payload((p, 1)), format="json").data
    blocked = manager_client.post(f"/api/products/{p.id}/archive")
    assert blocked.status_code == 409 and blocked.data["error"]["code"] == "product_has_reservations"
    manager_client.post(f"/api/orders/{order['id']}/cancel")
    archived = manager_client.post(f"/api/products/{p.id}/archive")
    assert archived.status_code == 200 and archived.data["is_archived"] is True
    assert manager_client.get("/api/products").data["count"] == 0
    assert manager_client.get("/api/products?archived=true").data["count"] == 1
    restored = manager_client.post(f"/api/products/{p.id}/unarchive")
    assert restored.data["is_archived"] is False


def test_search_filter_sort_and_paginate(org, staff_client):
    cat = Category.objects.create(organization=org, name="Bath")
    make_product(org, stock=50, sku="BTH-SOAP", category=cat, threshold=5)
    make_product(org, stock=3, sku="BTH-TOWEL", category=cat, threshold=5)
    make_product(org, stock=0, sku="KIT-MUG", threshold=5)
    for i in range(30):
        make_product(org, stock=100, sku=f"BULK-{i:02d}")

    assert staff_client.get("/api/products?search=bth").data["count"] == 2
    assert staff_client.get(f"/api/products?category={cat.id}").data["count"] == 2
    low = staff_client.get("/api/products?stock_status=low_stock").data
    assert [r["sku"] for r in low["results"]] == ["BTH-TOWEL"]
    out = staff_client.get("/api/products?stock_status=out_of_stock").data
    assert [r["sku"] for r in out["results"]] == ["KIT-MUG"]
    page = staff_client.get("/api/products?page_size=10&page=2&ordering=-available_qty").data
    assert page["count"] == 33 and page["total_pages"] == 4 and len(page["results"]) == 10
    ordered = staff_client.get("/api/products?ordering=available_qty&page_size=1").data
    assert ordered["results"][0]["sku"] == "KIT-MUG"


def test_product_list_has_no_n_plus_one(org, staff_client, django_assert_max_num_queries):
    from apps.purchasing.models import Supplier, SupplierProduct

    s = Supplier.objects.create(organization=org, name="S")
    for _ in range(20):
        p = make_product(org, stock=1, category=Category.objects.get_or_create(organization=org, name="C")[0])
        SupplierProduct.objects.create(supplier=s, product=p)
    with django_assert_max_num_queries(5):
        res = staff_client.get("/api/products?page_size=50")
    assert len(res.data["results"]) == 20


def _csv(text: str) -> io.BytesIO:
    f = io.BytesIO(text.encode())
    f.name = "products.csv"
    return f


def test_csv_import_creates_updates_and_sets_stock(org, manager_client):
    existing = make_product(org, stock=4, sku="EXIST-1")
    content = (
        "sku,name,category,unit_price,unit_cost,quantity,low_stock_threshold\n"
        "new-1,Linen Towel,Bath,22.00,7.20,15,6\n"
        "EXIST-1,Updated Name,Kitchen,30.00,12.00,10,\n"
    )
    res = manager_client.post("/api/products/import", {"file": _csv(content)}, format="multipart")
    assert res.status_code == 200, res.data
    assert res.data == {"created": 1, "updated": 1, "stock_changes": 2, "rows": 2}
    existing.refresh_from_db()
    assert existing.name == "Updated Name" and existing.on_hand == 10
    new = Product.objects.get(organization=org, sku="NEW-1")
    assert new.on_hand == 15 and new.low_stock_threshold == 6 and new.category.name == "Bath"
    assert InventoryMovement.objects.filter(movement_type="import").count() == 2
    assert AuditLog.objects.filter(action="product.imported").exists()


def test_csv_import_is_all_or_nothing(org, manager_client):
    content = "sku,name,unit_price,unit_cost\nOK-1,Fine,1.00,0.50\nBAD-1,,abc,-1\n"
    res = manager_client.post("/api/products/import", {"file": _csv(content)}, format="multipart")
    assert res.status_code == 409
    assert res.data["error"]["code"] == "invalid_rows"
    errors = res.data["error"]["details"]["rows"][0]
    assert errors["row"] == 3 and len(errors["errors"]) == 3
    assert not Product.objects.filter(organization=org).exists()


def test_csv_import_missing_columns(manager_client):
    res = manager_client.post("/api/products/import", {"file": _csv("sku,name\nA,B\n")}, format="multipart")
    assert res.status_code == 409 and res.data["error"]["code"] == "invalid_csv"


def test_csv_export_round_trip_and_formula_escaping(org, staff_client):
    p = make_product(org, stock=7, sku="EXP-1")
    Product.objects.filter(pk=p.pk).update(name="=HYPERLINK(evil)")
    res = staff_client.get("/api/products/export")
    assert res.status_code == 200 and res["Content-Type"].startswith("text/csv")
    text = res.content.decode()
    assert text.splitlines()[0].startswith("sku,name,category")
    assert "'=HYPERLINK(evil)" in text and "EXP-1" in text


def test_categories_crud_with_counts(org, manager_client):
    res = manager_client.post("/api/categories", {"name": "Kitchen"}, format="json")
    assert res.status_code == 201
    dup = manager_client.post("/api/categories", {"name": "kitchen"}, format="json")
    assert dup.status_code == 400
    make_product(org, category=Category.objects.get(pk=res.data["id"]))
    listing = manager_client.get("/api/categories").data
    assert listing[0]["product_count"] == 1


def test_price_and_cost_changes_are_audited(org, manager_client):
    p = make_product(org, price="10.00", cost="4.00")
    manager_client.patch(f"/api/products/{p.id}", {"name": "Renamed"}, format="json")
    assert not AuditLog.objects.filter(action="product.pricing_changed").exists()
    manager_client.patch(f"/api/products/{p.id}", {"unit_price": "12.50"}, format="json")
    log = AuditLog.objects.get(action="product.pricing_changed")
    assert log.metadata == {"unit_price": {"from": "10.00", "to": "12.50"}}

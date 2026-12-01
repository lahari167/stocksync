"""Purchase order lifecycle and goods receiving.

``receive_goods`` is the only path that adds supplier stock. It locks the
purchase order, then its products (id order), validates every quantity
against what is still outstanding, and writes one ``receipt`` movement per
line. Over-receiving is impossible: the outstanding check runs under the
lock and a CHECK constraint backs it up. Clients should also send an
``Idempotency-Key`` so a retried submission is replayed, not re-applied.
"""

from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from django.db import transaction
from django.http import Http404
from django.utils import timezone

from apps.accounts.models import Organization
from apps.audit import service as audit
from apps.core.exceptions import DomainError, InvalidTransition
from apps.inventory.models import MovementType
from apps.inventory.services import apply_movement, lock_products

from .models import (
    PO_TRANSITIONS,
    GoodsReceipt,
    GoodsReceiptItem,
    PurchaseOrder,
    PurchaseOrderItem,
    PurchaseOrderStatus,
    Supplier,
    SupplierProduct,
)

CENT = Decimal("0.01")


def _lock_po(organization_id: int, po_id: int) -> PurchaseOrder:
    try:
        return PurchaseOrder.objects.select_for_update().get(organization_id=organization_id, pk=po_id)
    except PurchaseOrder.DoesNotExist as exc:
        raise Http404 from exc


def _transition(po: PurchaseOrder, target: str) -> None:
    if target not in PO_TRANSITIONS[po.status]:
        raise InvalidTransition(
            f"Cannot move {po.reference} from {po.status} to {target}.",
            details={"from": po.status, "to": target},
        )
    po.status = target


def _recalculate_total(po: PurchaseOrder) -> None:
    total = sum((i.unit_cost * i.quantity_ordered for i in po.items.all()), Decimal("0"))
    po.total_cost = total.quantize(CENT, rounding=ROUND_HALF_UP)


def _write_items(po: PurchaseOrder, organization_id: int, lines: list[dict[str, Any]]) -> None:
    from apps.inventory.models import Product

    if not lines:
        raise DomainError("A purchase order needs at least one line.", code="empty_purchase_order")
    ids = [int(line["product_id"]) for line in lines]
    if len(ids) != len(set(ids)):
        raise DomainError("Each product may appear only once.", code="duplicate_product")
    products = {p.id: p for p in Product.objects.filter(organization_id=organization_id, id__in=ids)}
    if len(products) != len(ids):
        raise DomainError("One or more products do not exist.", code="product_not_found")
    po.items.all().delete()
    PurchaseOrderItem.objects.bulk_create(
        PurchaseOrderItem(
            purchase_order=po,
            product=products[int(line["product_id"])],
            quantity_ordered=int(line["quantity_ordered"]),
            unit_cost=Decimal(line["unit_cost"]).quantize(CENT, rounding=ROUND_HALF_UP),
        )
        for line in lines
    )
    # Remember the supplier for each product so future POs can prefill.
    for line in lines:
        SupplierProduct.objects.update_or_create(
            supplier_id=po.supplier_id,
            product_id=int(line["product_id"]),
            defaults={"unit_cost": Decimal(line["unit_cost"])},
        )


@transaction.atomic
def create_purchase_order(
    *,
    organization_id: int,
    user: Any,
    supplier_id: int,
    lines: list[dict[str, Any]],
    expected_date: Any = None,
    notes: str = "",
) -> PurchaseOrder:
    if not Supplier.objects.filter(organization_id=organization_id, pk=supplier_id).exists():
        raise DomainError("Supplier does not exist.", code="supplier_not_found")
    org = Organization.objects.select_for_update().get(pk=organization_id)
    po = PurchaseOrder.objects.create(
        organization_id=organization_id,
        number=org.next_po_number,
        supplier_id=supplier_id,
        expected_date=expected_date,
        notes=notes,
        created_by=user,
    )
    org.next_po_number += 1
    org.save(update_fields=["next_po_number", "updated_at"])
    _write_items(po, organization_id, lines)
    _recalculate_total(po)
    po.save(update_fields=["total_cost", "updated_at"])
    return po


@transaction.atomic
def update_draft(
    *, organization_id: int, po_id: int, data: dict[str, Any], lines: list[dict[str, Any]] | None
) -> PurchaseOrder:
    po = _lock_po(organization_id, po_id)
    if po.status != PurchaseOrderStatus.DRAFT:
        raise InvalidTransition("Only draft purchase orders can be edited.", code="not_editable")
    for field in ("expected_date", "notes"):
        if field in data:
            setattr(po, field, data[field])
    if "supplier_id" in data:
        if not Supplier.objects.filter(organization_id=organization_id, pk=data["supplier_id"]).exists():
            raise DomainError("Supplier does not exist.", code="supplier_not_found")
        po.supplier_id = data["supplier_id"]
    if lines is not None:
        _write_items(po, organization_id, lines)
    _recalculate_total(po)
    po.save()
    return po


@transaction.atomic
def mark_ordered(*, organization_id: int, po_id: int, user: Any) -> PurchaseOrder:
    po = _lock_po(organization_id, po_id)
    if po.status == PurchaseOrderStatus.ORDERED:
        return po
    _transition(po, PurchaseOrderStatus.ORDERED)
    po.ordered_at = timezone.now()
    po.save(update_fields=["status", "ordered_at", "updated_at"])
    return po


@transaction.atomic
def cancel_purchase_order(
    *, organization_id: int, po_id: int, user: Any, request: Any = None
) -> PurchaseOrder:
    po = _lock_po(organization_id, po_id)
    if po.status == PurchaseOrderStatus.CANCELLED:
        return po
    _transition(po, PurchaseOrderStatus.CANCELLED)
    po.cancelled_at = timezone.now()
    po.save(update_fields=["status", "cancelled_at", "updated_at"])
    audit.record(
        organization_id=organization_id,
        actor=user,
        action="purchase_order.cancelled",
        entity_type="purchase_order",
        entity_id=po.id,
        summary=f"Cancelled {po.reference}",
        request=request,
    )
    return po


@transaction.atomic
def receive_goods(
    *,
    organization_id: int,
    po_id: int,
    user: Any,
    lines: list[dict[str, int]],
    note: str = "",
    request: Any = None,
) -> GoodsReceipt:
    po = _lock_po(organization_id, po_id)
    if po.status not in (PurchaseOrderStatus.ORDERED, PurchaseOrderStatus.PARTIALLY_RECEIVED):
        raise InvalidTransition(
            f"{po.reference} is {po.status}; only ordered purchase orders can be received.",
            details={"status": po.status},
        )
    requested: dict[int, int] = {}
    for line in lines:
        qty = int(line["quantity"])
        if qty < 0:
            raise DomainError("Quantities cannot be negative.", code="invalid_quantity")
        if qty:
            item_id = int(line["item_id"])
            requested[item_id] = requested.get(item_id, 0) + qty
    if not requested:
        raise DomainError("Enter a quantity for at least one line.", code="empty_receipt")

    items = {i.id: i for i in PurchaseOrderItem.objects.select_for_update().filter(purchase_order=po)}
    unknown = [i for i in requested if i not in items]
    if unknown:
        raise DomainError(
            "Line does not belong to this purchase order.", code="invalid_line", details={"item_ids": unknown}
        )
    over = [
        {"item_id": iid, "outstanding": items[iid].quantity_outstanding, "requested": qty}
        for iid, qty in requested.items()
        if qty > items[iid].quantity_outstanding
    ]
    if over:
        raise DomainError(
            "Received quantity exceeds what is outstanding.", code="over_receipt", details={"lines": over}
        )

    products = lock_products(organization_id, [items[iid].product_id for iid in requested])
    receipt = GoodsReceipt.objects.create(
        organization_id=organization_id, purchase_order=po, note=note[:255], received_by=user
    )
    receipt_items = []
    units = 0
    for iid, qty in requested.items():
        item = items[iid]
        item.quantity_received += qty
        item.save(update_fields=["quantity_received"])
        receipt_items.append(GoodsReceiptItem(receipt=receipt, purchase_order_item=item, quantity=qty))
        apply_movement(
            products[item.product_id],
            movement_type=MovementType.RECEIPT,
            user=user,
            on_hand_delta=qty,
            reference_type="purchase_order",
            reference_id=po.id,
            reference_label=po.reference,
            unit_cost=item.unit_cost,
        )
        units += qty
    GoodsReceiptItem.objects.bulk_create(receipt_items)

    fully_received = all(i.quantity_received >= i.quantity_ordered for i in items.values())
    target = PurchaseOrderStatus.RECEIVED if fully_received else PurchaseOrderStatus.PARTIALLY_RECEIVED
    _transition(po, target)
    if fully_received:
        po.received_at = timezone.now()
    po.save(update_fields=["status", "received_at", "updated_at"])
    audit.record(
        organization_id=organization_id,
        actor=user,
        action="purchase_order.received",
        entity_type="purchase_order",
        entity_id=po.id,
        summary=f"Received {units} units on {po.reference} ({target.replace('_', ' ')})",
        metadata={"receipt_id": receipt.id, "lines": {str(k): v for k, v in requested.items()}},
        request=request,
    )
    return receipt

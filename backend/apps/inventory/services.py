"""Stock mutation primitives.

Every change to ``Product.on_hand`` or ``Product.reserved`` goes through
``apply_movement`` so that:

* the product row is locked (``SELECT ... FOR UPDATE``) by the caller first,
* the new balance is validated before writing (no negative stock, no
  reservation above on-hand), and
* exactly one immutable ``InventoryMovement`` row records the change.

Callers lock all affected products in ascending primary-key order via
``lock_products`` so two transactions touching overlapping products always
acquire locks in the same order and cannot deadlock.
"""

from __future__ import annotations

from collections.abc import Iterable
from decimal import Decimal
from typing import Any

from django.db import transaction

from apps.core.exceptions import DomainError, InsufficientStock

from .models import InventoryMovement, MovementType, Product


def lock_products(organization_id: int, product_ids: Iterable[int]) -> dict[int, Product]:
    ids = sorted(set(product_ids))
    products = list(
        Product.objects.select_for_update().filter(organization_id=organization_id, id__in=ids).order_by("id")
    )
    found = {p.id: p for p in products}
    missing = [pid for pid in ids if pid not in found]
    if missing:
        raise DomainError(
            "One or more products do not exist.", code="product_not_found", details={"product_ids": missing}
        )
    return found


def apply_movement(
    product: Product,
    *,
    movement_type: str,
    user: Any,
    on_hand_delta: int = 0,
    reserved_delta: int = 0,
    sold_delta: int = 0,
    reason: str = "",
    note: str = "",
    reference_type: str = "",
    reference_id: int | None = None,
    reference_label: str = "",
    unit_cost: Decimal | None = None,
) -> InventoryMovement:
    """Apply a stock change to an already-locked product and log it."""
    if not transaction.get_connection().in_atomic_block:
        raise RuntimeError("apply_movement must run inside transaction.atomic()")

    new_on_hand = product.on_hand + on_hand_delta
    new_reserved = product.reserved + reserved_delta
    if new_on_hand < 0:
        raise InsufficientStock(
            f"{product.sku} would go below zero on hand.",
            details={"product_id": product.id, "sku": product.sku, "on_hand": product.on_hand},
        )
    if new_reserved < 0:
        raise DomainError(f"{product.sku} has no reserved stock to release.", code="invalid_reservation")
    if new_reserved > new_on_hand:
        raise InsufficientStock(
            f"Only {product.on_hand - product.reserved} of {product.sku} available.",
            details={
                "product_id": product.id,
                "sku": product.sku,
                "available": product.on_hand - product.reserved,
            },
        )

    product.on_hand = new_on_hand
    product.reserved = new_reserved
    product.sold += sold_delta
    product.save(update_fields=["on_hand", "reserved", "sold", "updated_at"])
    return InventoryMovement.objects.create(
        organization_id=product.organization_id,
        product=product,
        movement_type=movement_type,
        on_hand_delta=on_hand_delta,
        reserved_delta=reserved_delta,
        on_hand_after=new_on_hand,
        reserved_after=new_reserved,
        reason=reason,
        note=note[:255],
        reference_type=reference_type,
        reference_id=reference_id,
        reference_label=reference_label,
        unit_cost=unit_cost,
        created_by=user if getattr(user, "is_authenticated", False) else None,
    )


@transaction.atomic
def adjust_stock(
    *,
    organization_id: int,
    product_id: int,
    user: Any,
    reason: str,
    note: str = "",
    delta: int | None = None,
    counted_quantity: int | None = None,
) -> InventoryMovement:
    """Manual adjustment. Either a signed ``delta`` or an absolute
    ``counted_quantity`` (cycle count) must be given; a reason is mandatory."""
    if not reason:
        raise DomainError("A reason is required for stock adjustments.", code="reason_required")
    product = lock_products(organization_id, [product_id])[product_id]
    if product.is_archived:
        raise DomainError("Archived products cannot be adjusted.", code="product_archived")
    if counted_quantity is not None:
        delta = counted_quantity - product.on_hand
    if not delta:
        raise DomainError("The adjustment does not change stock.", code="no_change")
    if product.on_hand + delta < product.reserved:
        raise InsufficientStock(
            f"{product.reserved} units of {product.sku} are reserved for open orders; "
            f"on hand cannot drop below that.",
            details={"product_id": product.id, "reserved": product.reserved},
        )
    return apply_movement(
        product,
        movement_type=MovementType.ADJUSTMENT,
        user=user,
        on_hand_delta=delta,
        reason=reason,
        note=note,
    )

"""Order lifecycle with transactional stock reservation.

State machine (see ``ORDER_TRANSITIONS``)::

    pending ──confirm──▶ confirmed ──fulfill──▶ fulfilled
       │                    │
       └──────cancel────────┴──▶ cancelled

* create   -> reserve stock for every line (pending)
* confirm  -> re-validate the reservation, mark confirmed
* fulfill  -> ship: on_hand -= qty, reserved -= qty, sold += qty
* cancel   -> release the reservation (reserved -= qty)

Each transition locks the order row, then the product rows in id order,
before reading stock. Repeating a transition the order has already made is a
no-op that returns the current state, so a retried request never double-
applies stock changes. Any other disallowed transition raises
``InvalidTransition`` (HTTP 409).
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from django.db import transaction
from django.utils import timezone

from apps.accounts.models import Organization
from apps.audit import service as audit
from apps.core.exceptions import DomainError, InsufficientStock, InvalidTransition
from apps.inventory.models import MovementType
from apps.inventory.services import apply_movement, lock_products

from .models import ORDER_TRANSITIONS, Order, OrderItem, OrderStatus

CENT = Decimal("0.01")


@dataclass(frozen=True)
class LineInput:
    product_id: int
    quantity: int
    unit_price: Decimal | None = None


def _money(value: Decimal) -> Decimal:
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


@transaction.atomic
def create_order(
    *,
    organization_id: int,
    user: Any,
    customer: dict[str, str],
    lines: list[LineInput],
    tax_rate: Decimal = Decimal("0"),
    notes: str = "",
    request: Any = None,
) -> Order:
    if not lines:
        raise DomainError("An order needs at least one line item.", code="empty_order")
    merged: dict[int, LineInput] = {}
    for line in lines:
        if line.quantity <= 0:
            raise DomainError("Quantities must be positive.", code="invalid_quantity")
        if line.product_id in merged:
            prev = merged[line.product_id]
            merged[line.product_id] = LineInput(
                line.product_id, prev.quantity + line.quantity, line.unit_price or prev.unit_price
            )
        else:
            merged[line.product_id] = line

    # Lock the organization row to allocate the next order number atomically.
    org = Organization.objects.select_for_update().get(pk=organization_id)
    products = lock_products(organization_id, merged.keys())

    shortages = []
    for pid, line in merged.items():
        product = products[pid]
        if product.is_archived:
            raise DomainError(f"{product.sku} is archived and cannot be sold.", code="product_archived")
        if product.available < line.quantity:
            shortages.append(
                {
                    "product_id": pid,
                    "sku": product.sku,
                    "name": product.name,
                    "requested": line.quantity,
                    "available": product.available,
                }
            )
    if shortages:
        names = ", ".join(f"{s['sku']} ({s['available']} available)" for s in shortages)
        raise InsufficientStock(f"Not enough stock: {names}.", details={"shortages": shortages})

    order = Order.objects.create(
        organization_id=organization_id,
        number=org.next_order_number,
        customer_name=customer.get("customer_name", ""),
        customer_email=customer.get("customer_email", ""),
        customer_phone=customer.get("customer_phone", ""),
        shipping_address=customer.get("shipping_address", ""),
        notes=notes,
        tax_rate=tax_rate,
        created_by=user,
    )
    org.next_order_number += 1
    org.save(update_fields=["next_order_number", "updated_at"])

    subtotal = Decimal("0")
    total_cost = Decimal("0")
    items = []
    for pid, line in merged.items():
        product = products[pid]
        price = _money(line.unit_price if line.unit_price is not None else product.unit_price)
        line_total = _money(price * line.quantity)
        subtotal += line_total
        total_cost += _money(product.unit_cost * line.quantity)
        items.append(
            OrderItem(
                order=order,
                product=product,
                product_name=product.name,
                sku=product.sku,
                quantity=line.quantity,
                unit_price=price,
                unit_cost=product.unit_cost,
                line_total=line_total,
            )
        )
        apply_movement(
            product,
            movement_type=MovementType.RESERVE,
            user=user,
            reserved_delta=line.quantity,
            reference_type="order",
            reference_id=order.id,
            reference_label=order.reference,
        )
    OrderItem.objects.bulk_create(items)

    order.subtotal = _money(subtotal)
    order.tax_amount = _money(subtotal * tax_rate / Decimal("100"))
    order.total = order.subtotal + order.tax_amount
    order.total_cost = _money(total_cost)
    order.save(update_fields=["subtotal", "tax_amount", "total", "total_cost", "updated_at"])
    return order


def _lock_order(organization_id: int, order_id: int) -> Order:
    try:
        return Order.objects.select_for_update().get(organization_id=organization_id, pk=order_id)
    except Order.DoesNotExist as exc:
        from django.http import Http404

        raise Http404 from exc


def _check_transition(order: Order, target: str) -> bool:
    """Return False when the order is already in ``target`` (idempotent no-op)."""
    if order.status == target:
        return False
    if target not in ORDER_TRANSITIONS[order.status]:
        raise InvalidTransition(
            f"Cannot move order {order.reference} from {order.status} to {target}.",
            details={"from": order.status, "to": target},
        )
    return True


@transaction.atomic
def confirm_order(*, organization_id: int, order_id: int, user: Any) -> Order:
    order = _lock_order(organization_id, order_id)
    if not _check_transition(order, OrderStatus.CONFIRMED):
        return order
    items = list(order.items.all())
    products = lock_products(organization_id, [i.product_id for i in items])
    for item in items:
        product = products[item.product_id]
        # The reservation made at creation must still be backed by stock.
        if product.reserved < item.quantity or product.on_hand < item.quantity:
            raise InsufficientStock(
                f"Reserved stock for {product.sku} is no longer available.",
                details={"product_id": product.id},
            )
    order.status = OrderStatus.CONFIRMED
    order.confirmed_at = timezone.now()
    order.save(update_fields=["status", "confirmed_at", "updated_at"])
    return order


@transaction.atomic
def fulfill_order(*, organization_id: int, order_id: int, user: Any) -> Order:
    order = _lock_order(organization_id, order_id)
    if not _check_transition(order, OrderStatus.FULFILLED):
        return order
    items = list(order.items.all())
    products = lock_products(organization_id, [i.product_id for i in items])
    for item in items:
        apply_movement(
            products[item.product_id],
            movement_type=MovementType.SALE,
            user=user,
            on_hand_delta=-item.quantity,
            reserved_delta=-item.quantity,
            sold_delta=item.quantity,
            reference_type="order",
            reference_id=order.id,
            reference_label=order.reference,
            unit_cost=item.unit_cost,
        )
    order.status = OrderStatus.FULFILLED
    order.fulfilled_at = timezone.now()
    order.save(update_fields=["status", "fulfilled_at", "updated_at"])
    return order


@transaction.atomic
def cancel_order(
    *, organization_id: int, order_id: int, user: Any, reason: str = "", request: Any = None
) -> Order:
    order = _lock_order(organization_id, order_id)
    if not _check_transition(order, OrderStatus.CANCELLED):
        return order
    items = list(order.items.all())
    products = lock_products(organization_id, [i.product_id for i in items])
    for item in items:
        apply_movement(
            products[item.product_id],
            movement_type=MovementType.RELEASE,
            user=user,
            reserved_delta=-item.quantity,
            reference_type="order",
            reference_id=order.id,
            reference_label=order.reference,
        )
    previous = order.status
    order.status = OrderStatus.CANCELLED
    order.cancelled_at = timezone.now()
    order.cancel_reason = reason[:255]
    order.save(update_fields=["status", "cancelled_at", "cancel_reason", "updated_at"])
    audit.record(
        organization_id=organization_id,
        actor=user,
        action="order.cancelled",
        entity_type="order",
        entity_id=order.id,
        summary=f"Cancelled {order.reference} ({previous}); reservation released",
        metadata={"reason": reason, "previous_status": previous, "total": str(order.total)},
        request=request,
    )
    return order

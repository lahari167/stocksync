from __future__ import annotations

from decimal import Decimal
from typing import Any

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import F, Q

from apps.core.models import TimestampedModel


class Category(TimestampedModel):
    organization = models.ForeignKey("accounts.Organization", on_delete=models.CASCADE)
    name = models.CharField(max_length=80)
    description = models.CharField(max_length=255, blank=True)

    class Meta:
        ordering = ["name"]
        verbose_name_plural = "categories"
        constraints = [
            models.UniqueConstraint(fields=["organization", "name"], name="uniq_category_name_per_org")
        ]

    def __str__(self) -> str:
        return self.name


class Product(TimestampedModel):
    """A sellable item and its current stock position.

    Stock columns:
    * ``on_hand``   physical units in the store or warehouse
    * ``reserved``  units held for pending/confirmed orders
    * ``available`` = on_hand - reserved (computed)
    * ``sold``      lifetime units shipped on fulfilled orders

    Database CHECK constraints make negative or over-reserved stock impossible
    even if application logic had a bug.
    """

    organization = models.ForeignKey("accounts.Organization", on_delete=models.CASCADE)
    category = models.ForeignKey(
        Category, on_delete=models.SET_NULL, null=True, blank=True, related_name="products"
    )
    name = models.CharField(max_length=160)
    sku = models.CharField(max_length=64)
    barcode = models.CharField(max_length=64, blank=True)
    description = models.TextField(blank=True)
    unit_price = models.DecimalField(
        max_digits=12, decimal_places=2, validators=[MinValueValidator(Decimal("0"))]
    )
    unit_cost = models.DecimalField(
        max_digits=12, decimal_places=2, validators=[MinValueValidator(Decimal("0"))]
    )
    low_stock_threshold = models.PositiveIntegerField(default=10)
    on_hand = models.IntegerField(default=0)
    reserved = models.IntegerField(default=0)
    sold = models.IntegerField(default=0)
    is_archived = models.BooleanField(default=False)

    class Meta:
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(fields=["organization", "sku"], name="uniq_product_sku_per_org"),
            models.UniqueConstraint(
                fields=["organization", "barcode"],
                condition=~Q(barcode=""),
                name="uniq_product_barcode_per_org",
            ),
            models.CheckConstraint(condition=Q(on_hand__gte=0), name="product_on_hand_non_negative"),
            models.CheckConstraint(condition=Q(reserved__gte=0), name="product_reserved_non_negative"),
            models.CheckConstraint(
                condition=Q(reserved__lte=F("on_hand")), name="product_reserved_lte_on_hand"
            ),
            models.CheckConstraint(condition=Q(sold__gte=0), name="product_sold_non_negative"),
            models.CheckConstraint(condition=Q(unit_price__gte=0), name="product_price_non_negative"),
            models.CheckConstraint(condition=Q(unit_cost__gte=0), name="product_cost_non_negative"),
        ]
        indexes = [
            models.Index(fields=["organization", "is_archived", "name"]),
            models.Index(fields=["organization", "category"]),
            models.Index(fields=["organization", "updated_at"]),
        ]

    def __str__(self) -> str:
        return f"{self.sku} {self.name}"

    @property
    def available(self) -> int:
        return self.on_hand - self.reserved

    @property
    def stock_status(self) -> str:
        if self.available <= 0:
            return "out_of_stock"
        if self.available <= self.low_stock_threshold:
            return "low_stock"
        return "in_stock"


class MovementType(models.TextChoices):
    INITIAL = "initial", "Initial stock"
    ADJUSTMENT = "adjustment", "Manual adjustment"
    IMPORT = "import", "CSV import"
    RESERVE = "reserve", "Reserved for order"
    RELEASE = "release", "Reservation released"
    SALE = "sale", "Shipped on order"
    RECEIPT = "receipt", "Received from supplier"


class AdjustmentReason(models.TextChoices):
    CYCLE_COUNT = "cycle_count", "Cycle count correction"
    DAMAGED = "damaged", "Damaged"
    LOST = "lost", "Lost or stolen"
    RETURNED = "returned", "Customer return"
    EXPIRED = "expired", "Expired"
    FOUND = "found", "Found stock"
    OTHER = "other", "Other"


class InventoryMovement(models.Model):
    """Immutable stock ledger. One row per change to on_hand or reserved.

    ``on_hand_after``/``reserved_after`` snapshot the balance after the
    movement, so the history can be audited without replaying the ledger.
    UPDATE and DELETE are blocked by a database trigger (migration 0002).
    """

    organization = models.ForeignKey("accounts.Organization", on_delete=models.CASCADE)
    product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name="movements")
    movement_type = models.CharField(max_length=16, choices=MovementType.choices)
    on_hand_delta = models.IntegerField(default=0)
    reserved_delta = models.IntegerField(default=0)
    on_hand_after = models.IntegerField()
    reserved_after = models.IntegerField()
    reason = models.CharField(max_length=24, blank=True)
    note = models.CharField(max_length=255, blank=True)
    reference_type = models.CharField(max_length=24, blank=True)
    reference_id = models.BigIntegerField(null=True, blank=True)
    reference_label = models.CharField(max_length=40, blank=True)
    unit_cost = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [
            models.Index(fields=["organization", "-created_at"]),
            models.Index(fields=["product", "-created_at"]),
            models.Index(fields=["reference_type", "reference_id"]),
        ]
        constraints = [
            models.CheckConstraint(
                condition=~Q(on_hand_delta=0) | ~Q(reserved_delta=0), name="movement_non_zero"
            ),
            models.CheckConstraint(
                condition=~Q(movement_type="adjustment") | ~Q(reason=""),
                name="adjustment_requires_reason",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.movement_type} {self.on_hand_delta:+d}/{self.reserved_delta:+d}"

    def save(self, *args: Any, **kwargs: Any) -> None:
        if self.pk is not None:
            raise ValueError("Inventory movements are immutable")
        super().save(*args, **kwargs)

    def delete(self, *args: Any, **kwargs: Any) -> Any:
        raise ValueError("Inventory movements are immutable")

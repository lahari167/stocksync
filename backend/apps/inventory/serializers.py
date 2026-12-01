from __future__ import annotations

from decimal import Decimal
from typing import Any

from rest_framework import serializers

from apps.purchasing.models import Supplier, SupplierProduct

from .models import AdjustmentReason, Category, InventoryMovement, Product


class CategorySerializer(serializers.ModelSerializer[Category]):
    product_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = Category
        fields = ["id", "name", "description", "product_count", "created_at"]
        read_only_fields = ["id", "created_at"]

    def validate_name(self, value: str) -> str:
        org_id = self.context["organization_id"]
        qs = Category.objects.filter(organization_id=org_id, name__iexact=value.strip())
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("A category with this name already exists.")
        return value.strip()


class SupplierLinkSerializer(serializers.ModelSerializer[SupplierProduct]):
    supplier_id = serializers.IntegerField(source="supplier.id", read_only=True)
    supplier_name = serializers.CharField(source="supplier.name", read_only=True)

    class Meta:
        model = SupplierProduct
        fields = ["supplier_id", "supplier_name", "supplier_sku", "unit_cost", "is_preferred"]


class ProductSerializer(serializers.ModelSerializer[Product]):
    category_name = serializers.CharField(source="category.name", read_only=True, default=None)
    available = serializers.IntegerField(read_only=True)
    stock_status = serializers.CharField(read_only=True)
    stock_value = serializers.SerializerMethodField()
    suppliers = SupplierLinkSerializer(source="supplier_links", many=True, read_only=True)
    supplier_ids = serializers.ListField(child=serializers.IntegerField(), write_only=True, required=False)
    initial_quantity = serializers.IntegerField(write_only=True, required=False, min_value=0)

    class Meta:
        model = Product
        fields = [
            "id",
            "name",
            "sku",
            "barcode",
            "description",
            "category",
            "category_name",
            "unit_price",
            "unit_cost",
            "low_stock_threshold",
            "on_hand",
            "reserved",
            "available",
            "sold",
            "stock_status",
            "stock_value",
            "is_archived",
            "suppliers",
            "supplier_ids",
            "initial_quantity",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "on_hand",
            "reserved",
            "sold",
            "is_archived",
            "created_at",
            "updated_at",
        ]

    def get_stock_value(self, obj: Product) -> str:
        return str((obj.unit_cost * obj.on_hand).quantize(Decimal("0.01")))

    def _org(self) -> int:
        return int(self.context["organization_id"])

    def validate_sku(self, value: str) -> str:
        value = value.strip().upper()
        if not value:
            raise serializers.ValidationError("SKU is required.")
        qs = Product.objects.filter(organization_id=self._org(), sku__iexact=value)
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("Another product already uses this SKU.")
        return value

    def validate_barcode(self, value: str) -> str:
        value = value.strip()
        if value:
            qs = Product.objects.filter(organization_id=self._org(), barcode=value)
            if self.instance:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError("Another product already uses this barcode.")
        return value

    def validate_category(self, value: Category | None) -> Category | None:
        if value is not None and value.organization_id != self._org():
            raise serializers.ValidationError("Category not found.")
        return value

    def validate_supplier_ids(self, value: list[int]) -> list[int]:
        ids = sorted(set(value))
        found = Supplier.objects.filter(organization_id=self._org(), id__in=ids).count()
        if found != len(ids):
            raise serializers.ValidationError("One or more suppliers were not found.")
        return ids

    def update(self, instance: Product, validated_data: dict[str, Any]) -> Product:
        validated_data.pop("supplier_ids", None)
        for key, value in validated_data.items():
            setattr(instance, key, value)
        # Only persist catalog fields. Stock columns are owned by
        # apply_movement and may have changed since this row was read.
        instance.save(update_fields=[*validated_data.keys(), "updated_at"])
        return instance

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        if self.instance is not None and "initial_quantity" in attrs:
            raise serializers.ValidationError(
                {"initial_quantity": "Use a stock adjustment to change quantity of an existing product."}
            )
        return attrs


class StockAdjustmentSerializer(serializers.Serializer[Any]):
    reason = serializers.ChoiceField(choices=AdjustmentReason.choices)
    note = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    delta = serializers.IntegerField(required=False)
    counted_quantity = serializers.IntegerField(required=False, min_value=0)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        has_delta = attrs.get("delta") is not None
        has_count = attrs.get("counted_quantity") is not None
        if has_delta == has_count:
            raise serializers.ValidationError("Provide either delta or counted_quantity.")
        if attrs.get("reason") == AdjustmentReason.OTHER and not attrs.get("note", "").strip():
            raise serializers.ValidationError({"note": "Describe the reason when choosing Other."})
        return attrs


class MovementSerializer(serializers.ModelSerializer[InventoryMovement]):
    product_name = serializers.CharField(source="product.name", read_only=True)
    product_sku = serializers.CharField(source="product.sku", read_only=True)
    created_by_name = serializers.CharField(source="created_by.full_name", read_only=True, default=None)

    class Meta:
        model = InventoryMovement
        fields = [
            "id",
            "product",
            "product_name",
            "product_sku",
            "movement_type",
            "on_hand_delta",
            "reserved_delta",
            "on_hand_after",
            "reserved_after",
            "reason",
            "note",
            "reference_type",
            "reference_id",
            "reference_label",
            "unit_cost",
            "created_by_name",
            "created_at",
        ]
        read_only_fields = fields

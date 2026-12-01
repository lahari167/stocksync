from __future__ import annotations

from decimal import Decimal
from typing import Any

from rest_framework import serializers

from .models import GoodsReceipt, GoodsReceiptItem, PurchaseOrder, PurchaseOrderItem, Supplier


class SupplierSerializer(serializers.ModelSerializer[Supplier]):
    product_count = serializers.IntegerField(read_only=True)
    open_po_count = serializers.IntegerField(read_only=True)
    total_purchased = serializers.DecimalField(max_digits=14, decimal_places=2, read_only=True)

    class Meta:
        model = Supplier
        fields = [
            "id",
            "name",
            "contact_name",
            "email",
            "phone",
            "address",
            "website",
            "lead_time_days",
            "notes",
            "is_active",
            "product_count",
            "open_po_count",
            "total_purchased",
            "created_at",
        ]
        read_only_fields = ["id", "created_at"]

    def validate_name(self, value: str) -> str:
        value = value.strip()
        qs = Supplier.objects.filter(organization_id=self.context["organization_id"], name__iexact=value)
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("A supplier with this name already exists.")
        return value


class PurchaseOrderItemSerializer(serializers.ModelSerializer[PurchaseOrderItem]):
    product_name = serializers.CharField(source="product.name", read_only=True)
    sku = serializers.CharField(source="product.sku", read_only=True)
    quantity_outstanding = serializers.IntegerField(read_only=True)
    line_total = serializers.SerializerMethodField()

    class Meta:
        model = PurchaseOrderItem
        fields = [
            "id",
            "product",
            "product_name",
            "sku",
            "quantity_ordered",
            "quantity_received",
            "quantity_outstanding",
            "unit_cost",
            "line_total",
        ]
        read_only_fields = fields

    def get_line_total(self, obj: PurchaseOrderItem) -> str:
        return str((obj.unit_cost * obj.quantity_ordered).quantize(Decimal("0.01")))


class GoodsReceiptItemSerializer(serializers.ModelSerializer[GoodsReceiptItem]):
    product_name = serializers.CharField(source="purchase_order_item.product.name", read_only=True)
    sku = serializers.CharField(source="purchase_order_item.product.sku", read_only=True)

    class Meta:
        model = GoodsReceiptItem
        fields = ["id", "purchase_order_item", "product_name", "sku", "quantity"]


class GoodsReceiptSerializer(serializers.ModelSerializer[GoodsReceipt]):
    items = GoodsReceiptItemSerializer(many=True, read_only=True)
    received_by_name = serializers.CharField(source="received_by.full_name", read_only=True, default=None)

    class Meta:
        model = GoodsReceipt
        fields = ["id", "note", "received_by_name", "created_at", "items"]


class PurchaseOrderListSerializer(serializers.ModelSerializer[PurchaseOrder]):
    reference = serializers.CharField(read_only=True)
    supplier_name = serializers.CharField(source="supplier.name", read_only=True)
    units_ordered = serializers.IntegerField(read_only=True)
    units_received = serializers.IntegerField(read_only=True)

    class Meta:
        model = PurchaseOrder
        fields = [
            "id",
            "number",
            "reference",
            "supplier",
            "supplier_name",
            "status",
            "expected_date",
            "total_cost",
            "units_ordered",
            "units_received",
            "created_at",
            "ordered_at",
            "received_at",
        ]


class PurchaseOrderDetailSerializer(serializers.ModelSerializer[PurchaseOrder]):
    reference = serializers.CharField(read_only=True)
    supplier_name = serializers.CharField(source="supplier.name", read_only=True)
    items = PurchaseOrderItemSerializer(many=True, read_only=True)
    receipts = GoodsReceiptSerializer(many=True, read_only=True)
    created_by_name = serializers.CharField(source="created_by.full_name", read_only=True, default=None)

    class Meta:
        model = PurchaseOrder
        fields = [
            "id",
            "number",
            "reference",
            "supplier",
            "supplier_name",
            "status",
            "expected_date",
            "notes",
            "total_cost",
            "items",
            "receipts",
            "created_by_name",
            "created_at",
            "ordered_at",
            "received_at",
            "cancelled_at",
        ]


class POLineInputSerializer(serializers.Serializer[Any]):
    product_id = serializers.IntegerField()
    quantity_ordered = serializers.IntegerField(min_value=1, max_value=1_000_000)
    unit_cost = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal("0"))


class PurchaseOrderWriteSerializer(serializers.Serializer[Any]):
    supplier_id = serializers.IntegerField()
    expected_date = serializers.DateField(required=False, allow_null=True)
    notes = serializers.CharField(required=False, allow_blank=True, default="")
    items = POLineInputSerializer(many=True, allow_empty=False)


class ReceiveLineSerializer(serializers.Serializer[Any]):
    item_id = serializers.IntegerField()
    quantity = serializers.IntegerField(min_value=0)


class ReceiveSerializer(serializers.Serializer[Any]):
    note = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    items = ReceiveLineSerializer(many=True, allow_empty=False)

from __future__ import annotations

from decimal import Decimal
from typing import Any

from rest_framework import serializers

from .models import Order, OrderItem


class OrderItemSerializer(serializers.ModelSerializer[OrderItem]):
    class Meta:
        model = OrderItem
        fields = ["id", "product", "product_name", "sku", "quantity", "unit_price", "unit_cost", "line_total"]
        read_only_fields = fields


class OrderListSerializer(serializers.ModelSerializer[Order]):
    reference = serializers.CharField(read_only=True)
    item_count = serializers.IntegerField(read_only=True)
    unit_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = Order
        fields = [
            "id",
            "number",
            "reference",
            "status",
            "customer_name",
            "customer_email",
            "total",
            "item_count",
            "unit_count",
            "created_at",
            "confirmed_at",
            "fulfilled_at",
            "cancelled_at",
        ]
        read_only_fields = fields


class OrderDetailSerializer(serializers.ModelSerializer[Order]):
    reference = serializers.CharField(read_only=True)
    items = OrderItemSerializer(many=True, read_only=True)
    created_by_name = serializers.CharField(source="created_by.full_name", read_only=True, default=None)
    gross_profit = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = [
            "id",
            "number",
            "reference",
            "status",
            "customer_name",
            "customer_email",
            "customer_phone",
            "shipping_address",
            "notes",
            "tax_rate",
            "subtotal",
            "tax_amount",
            "total",
            "total_cost",
            "gross_profit",
            "items",
            "created_by_name",
            "created_at",
            "updated_at",
            "confirmed_at",
            "fulfilled_at",
            "cancelled_at",
            "cancel_reason",
        ]
        read_only_fields = fields

    def get_gross_profit(self, obj: Order) -> str:
        return str(obj.subtotal - obj.total_cost)


class OrderLineInputSerializer(serializers.Serializer[Any]):
    product_id = serializers.IntegerField()
    quantity = serializers.IntegerField(min_value=1, max_value=100000)
    unit_price = serializers.DecimalField(
        max_digits=12, decimal_places=2, min_value=Decimal("0"), required=False
    )


class OrderCreateSerializer(serializers.Serializer[Any]):
    customer_name = serializers.CharField(max_length=120)
    customer_email = serializers.EmailField(required=False, allow_blank=True, default="")
    customer_phone = serializers.CharField(max_length=40, required=False, allow_blank=True, default="")
    shipping_address = serializers.CharField(required=False, allow_blank=True, default="")
    notes = serializers.CharField(required=False, allow_blank=True, default="")
    tax_rate = serializers.DecimalField(
        max_digits=5, decimal_places=2, min_value=Decimal("0"), max_value=Decimal("100"), default=Decimal("0")
    )
    items = OrderLineInputSerializer(many=True, allow_empty=False)


class OrderCancelSerializer(serializers.Serializer[Any]):
    reason = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")

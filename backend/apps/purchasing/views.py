from __future__ import annotations

from decimal import Decimal
from typing import Any

import django_filters
from django.db.models import Count, DecimalField, OuterRef, Prefetch, QuerySet, Subquery, Sum, Value
from django.db.models.functions import Coalesce
from django_filters.rest_framework import DjangoFilterBackend
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.filters import OrderingFilter
from rest_framework.request import Request
from rest_framework.response import Response

from apps.core.auth import current_user, request_org_id
from apps.core.filters import ReferenceSearchFilter
from apps.core.idempotency import idempotent
from apps.core.mixins import TenantScopedMixin

from . import services
from .models import (
    GoodsReceipt,
    GoodsReceiptItem,
    PurchaseOrder,
    PurchaseOrderItem,
    PurchaseOrderStatus,
    Supplier,
)
from .serializers import (
    PurchaseOrderDetailSerializer,
    PurchaseOrderListSerializer,
    PurchaseOrderWriteSerializer,
    ReceiveSerializer,
    SupplierSerializer,
)

OPEN_PO = [PurchaseOrderStatus.DRAFT, PurchaseOrderStatus.ORDERED, PurchaseOrderStatus.PARTIALLY_RECEIVED]


class SupplierViewSet(TenantScopedMixin, viewsets.ModelViewSet[Supplier]):
    serializer_class = SupplierSerializer
    queryset = Supplier.objects.all()
    search_fields = ["name", "contact_name", "email"]
    ordering_fields = ["name", "created_at", "lead_time_days"]
    ordering = ["name"]
    filterset_fields = ["is_active"]
    http_method_names = ["get", "post", "patch", "head", "options"]

    def get_queryset(self) -> QuerySet[Supplier]:
        # Subqueries keep each aggregate independent (joining both relations
        # in one query would multiply the counts).
        products = Supplier.objects.filter(pk=OuterRef("pk")).annotate(c=Count("catalog")).values("c")
        open_pos = (
            PurchaseOrder.objects.filter(supplier=OuterRef("pk"), status__in=OPEN_PO)
            .values("supplier")
            .annotate(c=Count("id"))
            .values("c")
        )
        purchased = (
            PurchaseOrder.objects.filter(supplier=OuterRef("pk"))
            .exclude(status__in=[PurchaseOrderStatus.DRAFT, PurchaseOrderStatus.CANCELLED])
            .values("supplier")
            .annotate(t=Sum("total_cost"))
            .values("t")
        )
        money: DecimalField[Decimal, Decimal] = DecimalField(max_digits=14, decimal_places=2)
        return (
            super()
            .get_queryset()
            .annotate(
                product_count=Coalesce(Subquery(products), 0),
                open_po_count=Coalesce(Subquery(open_pos), 0),
                total_purchased=Coalesce(
                    Subquery(purchased, output_field=money), Value(0, output_field=money)
                ),
            )
        )


class PurchaseOrderFilter(django_filters.FilterSet):
    status = django_filters.MultipleChoiceFilter(choices=PurchaseOrderStatus.choices)
    supplier = django_filters.NumberFilter(field_name="supplier_id")

    class Meta:
        model = PurchaseOrder
        fields = ["status", "supplier"]


IDEMPOTENCY_HEADER = OpenApiParameter("Idempotency-Key", str, OpenApiParameter.HEADER, required=False)


class PurchaseOrderViewSet(
    TenantScopedMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet[PurchaseOrder],
):
    queryset = PurchaseOrder.objects.select_related("supplier")
    filterset_class = PurchaseOrderFilter
    filter_backends = [DjangoFilterBackend, ReferenceSearchFilter, OrderingFilter]
    search_fields = ["supplier__name", "=number", "notes"]
    ordering_fields = ["created_at", "expected_date", "total_cost", "number"]
    ordering = ["-created_at"]
    # Receiving goods is a warehouse task, so staff may do it; creating and
    # cancelling purchase orders commits money and needs a manager.
    role_rules = {
        "list": "staff",
        "retrieve": "staff",
        "receive": "staff",
        "create": "manager",
        "partial_update": "manager",
        "mark_ordered": "manager",
        "cancel": "manager",
    }
    http_method_names = ["get", "post", "patch", "head", "options"]

    def get_queryset(self) -> QuerySet[PurchaseOrder]:
        qs = super().get_queryset()
        if self.action == "list":
            return qs.annotate(
                units_ordered=Coalesce(Sum("items__quantity_ordered"), 0),
                units_received=Coalesce(Sum("items__quantity_received"), 0),
            )
        return qs.select_related("created_by").prefetch_related(
            Prefetch("items", queryset=PurchaseOrderItem.objects.select_related("product")),
            Prefetch(
                "receipts",
                queryset=GoodsReceipt.objects.select_related("received_by").prefetch_related(
                    Prefetch(
                        "items",
                        queryset=GoodsReceiptItem.objects.select_related("purchase_order_item__product"),
                    )
                ),
            ),
        )

    def get_serializer_class(self) -> Any:
        return PurchaseOrderListSerializer if self.action == "list" else PurchaseOrderDetailSerializer

    def _detail(self, po: PurchaseOrder, code: int = status.HTTP_200_OK) -> Response:
        self.action = "retrieve"
        return Response(PurchaseOrderDetailSerializer(self.get_queryset().get(pk=po.pk)).data, status=code)

    @extend_schema(
        request=PurchaseOrderWriteSerializer,
        responses={201: PurchaseOrderDetailSerializer},
        parameters=[IDEMPOTENCY_HEADER],
    )
    @idempotent
    def create(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        serializer = PurchaseOrderWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        po = services.create_purchase_order(
            organization_id=request_org_id(request),
            user=current_user(request),
            supplier_id=data["supplier_id"],
            lines=data["items"],
            expected_date=data.get("expected_date"),
            notes=data["notes"],
        )
        return self._detail(po, status.HTTP_201_CREATED)

    @extend_schema(request=PurchaseOrderWriteSerializer, responses=PurchaseOrderDetailSerializer)
    def partial_update(self, request: Request, pk: Any = None) -> Response:
        serializer = PurchaseOrderWriteSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        lines = data.pop("items", None)
        po = services.update_draft(
            organization_id=request_org_id(request), po_id=int(pk), data=data, lines=lines
        )
        return self._detail(po)

    @extend_schema(request=None, responses=PurchaseOrderDetailSerializer)
    @action(detail=True, methods=["post"], url_path="mark-ordered")
    def mark_ordered(self, request: Request, pk: Any = None) -> Response:
        po = services.mark_ordered(
            organization_id=request_org_id(request), po_id=int(pk), user=current_user(request)
        )
        return self._detail(po)

    @extend_schema(request=None, responses=PurchaseOrderDetailSerializer)
    @action(detail=True, methods=["post"])
    def cancel(self, request: Request, pk: Any = None) -> Response:
        po = services.cancel_purchase_order(
            organization_id=request_org_id(request),
            po_id=int(pk),
            user=current_user(request),
            request=request,
        )
        return self._detail(po)

    @extend_schema(
        request=ReceiveSerializer,
        responses={201: PurchaseOrderDetailSerializer},
        parameters=[IDEMPOTENCY_HEADER],
    )
    @action(detail=True, methods=["post"])
    @idempotent
    def receive(self, request: Request, pk: Any = None) -> Response:
        serializer = ReceiveSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        receipt = services.receive_goods(
            organization_id=request_org_id(request),
            po_id=int(pk),
            user=current_user(request),
            lines=serializer.validated_data["items"],
            note=serializer.validated_data["note"],
            request=request,
        )
        return self._detail(receipt.purchase_order, status.HTTP_201_CREATED)

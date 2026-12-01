from __future__ import annotations

from typing import Any

import django_filters
from django.db.models import Count, QuerySet, Sum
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
from .models import Order, OrderStatus
from .serializers import (
    OrderCancelSerializer,
    OrderCreateSerializer,
    OrderDetailSerializer,
    OrderListSerializer,
)

IDEMPOTENCY_HEADER = OpenApiParameter(
    "Idempotency-Key",
    str,
    OpenApiParameter.HEADER,
    required=False,
    description="Unique key per logical request. Retries with the same key replay the first response.",
)


class OrderFilter(django_filters.FilterSet):
    status = django_filters.MultipleChoiceFilter(choices=OrderStatus.choices)
    date_from = django_filters.DateFilter(field_name="created_at", lookup_expr="date__gte")
    date_to = django_filters.DateFilter(field_name="created_at", lookup_expr="date__lte")
    product = django_filters.NumberFilter(field_name="items__product_id")

    class Meta:
        model = Order
        fields = ["status", "date_from", "date_to", "product"]


class OrderViewSet(
    TenantScopedMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet[Order],
):
    queryset = Order.objects.all()
    filterset_class = OrderFilter
    filter_backends = [DjangoFilterBackend, ReferenceSearchFilter, OrderingFilter]
    search_fields = ["customer_name", "customer_email", "=number"]
    ordering_fields = ["created_at", "total", "number", "customer_name"]
    ordering = ["-created_at"]
    # Staff run day-to-day order processing; cancelling (which releases stock
    # and is audited) needs a manager.
    role_rules = {
        "list": "staff",
        "retrieve": "staff",
        "create": "staff",
        "confirm": "staff",
        "fulfill": "staff",
        "cancel": "manager",
    }

    def get_queryset(self) -> QuerySet[Order]:
        qs = super().get_queryset()
        if self.action == "list":
            qs = qs.annotate(item_count=Count("items"), unit_count=Sum("items__quantity"))
            if "product" in self.request.query_params:
                qs = qs.distinct()
            return qs
        return qs.select_related("created_by").prefetch_related("items")

    def get_serializer_class(self) -> Any:
        return OrderListSerializer if self.action == "list" else OrderDetailSerializer

    def _detail(self, order: Order, code: int = status.HTTP_200_OK) -> Response:
        fresh = self.get_queryset().get(pk=order.pk)
        return Response(OrderDetailSerializer(fresh).data, status=code)

    @extend_schema(
        request=OrderCreateSerializer, responses={201: OrderDetailSerializer}, parameters=[IDEMPOTENCY_HEADER]
    )
    @idempotent
    def create(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        serializer = OrderCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        order = services.create_order(
            organization_id=request_org_id(request),
            user=current_user(request),
            customer={
                k: data[k] for k in ("customer_name", "customer_email", "customer_phone", "shipping_address")
            },
            lines=[
                services.LineInput(i["product_id"], i["quantity"], i.get("unit_price")) for i in data["items"]
            ],
            tax_rate=data["tax_rate"],
            notes=data["notes"],
            request=request,
        )
        return self._detail(order, status.HTTP_201_CREATED)

    @extend_schema(request=None, responses=OrderDetailSerializer)
    @action(detail=True, methods=["post"])
    def confirm(self, request: Request, pk: Any = None) -> Response:
        order = services.confirm_order(
            organization_id=request_org_id(request), order_id=int(pk), user=current_user(request)
        )
        return self._detail(order)

    @extend_schema(request=None, responses=OrderDetailSerializer)
    @action(detail=True, methods=["post"])
    def fulfill(self, request: Request, pk: Any = None) -> Response:
        order = services.fulfill_order(
            organization_id=request_org_id(request), order_id=int(pk), user=current_user(request)
        )
        return self._detail(order)

    @extend_schema(request=OrderCancelSerializer, responses=OrderDetailSerializer)
    @action(detail=True, methods=["post"])
    def cancel(self, request: Request, pk: Any = None) -> Response:
        serializer = OrderCancelSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        order = services.cancel_order(
            organization_id=request_org_id(request),
            order_id=int(pk),
            user=current_user(request),
            reason=serializer.validated_data["reason"],
            request=request,
        )
        return self._detail(order)

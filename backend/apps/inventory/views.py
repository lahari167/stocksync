from __future__ import annotations

from typing import Any

import django_filters
from django.db import transaction
from django.db.models import Count, F, Prefetch, Q, QuerySet
from django.http import HttpResponse
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, extend_schema, inline_serializer
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.request import Request
from rest_framework.response import Response

from apps.audit import service as audit
from apps.core.auth import current_org, current_user, request_org_id
from apps.core.exceptions import DomainError
from apps.core.idempotency import idempotent
from apps.core.mixins import TenantScopedMixin
from apps.purchasing.models import SupplierProduct

from . import csv_io
from .models import Category, InventoryMovement, MovementType, Product
from .serializers import (
    CategorySerializer,
    MovementSerializer,
    ProductSerializer,
    StockAdjustmentSerializer,
)
from .services import adjust_stock, apply_movement, lock_products


class CategoryViewSet(TenantScopedMixin, viewsets.ModelViewSet[Category]):
    serializer_class = CategorySerializer
    queryset = Category.objects.all()
    pagination_class = None
    search_fields = ["name"]
    ordering_fields = ["name", "created_at"]

    def get_queryset(self) -> QuerySet[Category]:
        return (
            super()
            .get_queryset()
            .annotate(product_count=Count("products", filter=Q(products__is_archived=False)))
        )


class ProductFilter(django_filters.FilterSet):
    category = django_filters.NumberFilter(field_name="category_id")
    stock_status = django_filters.ChoiceFilter(
        choices=[("in_stock", "In stock"), ("low_stock", "Low stock"), ("out_of_stock", "Out of stock")],
        method="filter_stock_status",
    )
    archived = django_filters.BooleanFilter(field_name="is_archived")
    supplier = django_filters.NumberFilter(field_name="supplier_links__supplier_id")

    class Meta:
        model = Product
        fields = ["category", "stock_status", "archived", "supplier"]

    def filter_stock_status(self, qs: QuerySet[Product], name: str, value: str) -> QuerySet[Product]:
        if value == "out_of_stock":
            return qs.filter(available_qty__lte=0)  # type: ignore[misc]
        if value == "low_stock":
            return qs.filter(available_qty__gt=0, available_qty__lte=F("low_stock_threshold"))  # type: ignore[misc]
        return qs.filter(available_qty__gt=F("low_stock_threshold"))  # type: ignore[misc]


class ProductViewSet(TenantScopedMixin, viewsets.ModelViewSet[Product]):
    serializer_class = ProductSerializer
    queryset = Product.objects.all()
    filterset_class = ProductFilter
    search_fields = ["name", "sku", "barcode"]
    ordering_fields = [
        "name",
        "sku",
        "unit_price",
        "unit_cost",
        "on_hand",
        "available_qty",
        "sold",
        "updated_at",
        "created_at",
    ]
    ordering = ["name"]
    http_method_names = ["get", "post", "patch", "head", "options"]
    role_rules = {
        "list": "staff",
        "retrieve": "staff",
        "movements": "staff",
        "export": "staff",
        "create": "manager",
        "partial_update": "manager",
        "archive": "manager",
        "unarchive": "manager",
        "adjust": "manager",
        "import_csv": "manager",
    }

    def get_queryset(self) -> QuerySet[Product]:
        qs = (
            super()
            .get_queryset()
            .select_related("category")
            .annotate(available_qty=F("on_hand") - F("reserved"))
        )
        if self.action in ("list", "export") and "archived" not in self.request.query_params:
            qs = qs.filter(is_archived=False)
        if self.action != "export":
            qs = qs.prefetch_related(
                Prefetch("supplier_links", queryset=SupplierProduct.objects.select_related("supplier"))
            )
        return qs.distinct() if "supplier" in self.request.query_params else qs

    def _sync_suppliers(self, product: Product, supplier_ids: list[int] | None) -> None:
        if supplier_ids is None:
            return
        SupplierProduct.objects.filter(product=product).exclude(supplier_id__in=supplier_ids).delete()
        existing = set(SupplierProduct.objects.filter(product=product).values_list("supplier_id", flat=True))
        SupplierProduct.objects.bulk_create(
            SupplierProduct(product=product, supplier_id=sid, unit_cost=product.unit_cost)
            for sid in supplier_ids
            if sid not in existing
        )

    @transaction.atomic
    def perform_create(self, serializer: Any) -> None:
        supplier_ids = serializer.validated_data.pop("supplier_ids", None)
        initial = serializer.validated_data.pop("initial_quantity", 0) or 0
        product = serializer.save(organization_id=request_org_id(self.request))
        self._sync_suppliers(product, supplier_ids)
        if initial:
            locked = lock_products(product.organization_id, [product.id])[product.id]
            apply_movement(
                locked,
                movement_type=MovementType.INITIAL,
                user=self.request.user,
                on_hand_delta=initial,
                note="Opening stock",
                unit_cost=product.unit_cost,
            )

    @transaction.atomic
    def perform_update(self, serializer: Any) -> None:
        supplier_ids = serializer.validated_data.get("supplier_ids")
        changes = {
            field: {"from": str(getattr(serializer.instance, field)), "to": str(value)}
            for field, value in serializer.validated_data.items()
            if field in ("unit_price", "unit_cost") and getattr(serializer.instance, field) != value
        }
        product = serializer.save()
        if changes:
            audit.record(
                organization_id=product.organization_id,
                actor=self.request.user,
                action="product.pricing_changed",
                entity_type="product",
                entity_id=product.id,
                summary=f"Changed {product.sku} "
                + ", ".join(
                    f"{k.removeprefix('unit_')} {v['from']} to {v['to']}" for k, v in changes.items()
                ),
                metadata=changes,
                request=self.request,
            )
        self._sync_suppliers(product, supplier_ids)

    def _fresh(self, pk: Any) -> Response:
        return Response(self.get_serializer(self.get_queryset().get(pk=pk)).data)

    def create(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)
        assert serializer.instance is not None
        response = self._fresh(serializer.instance.pk)
        response.status_code = status.HTTP_201_CREATED
        return response

    def partial_update(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        product = self.get_object()
        serializer = self.get_serializer(product, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        self.perform_update(serializer)
        return self._fresh(product.pk)

    def _set_archived(self, request: Request, archived: bool) -> Response:
        product = self.get_object()
        with transaction.atomic():
            product = lock_products(product.organization_id, [product.pk])[product.pk]
            if archived and product.reserved > 0:
                raise DomainError(
                    f"{product.reserved} units are reserved for open orders. Fulfil or cancel them first.",
                    code="product_has_reservations",
                )
            Product.objects.filter(pk=product.pk).update(is_archived=archived, updated_at=timezone.now())
            audit.record(
                organization_id=product.organization_id,
                actor=current_user(request),
                action="product.archived" if archived else "product.restored",
                entity_type="product",
                entity_id=product.id,
                summary=f"{'Archived' if archived else 'Restored'} {product.sku} {product.name}",
                request=request,
            )
        return self._fresh(product.pk)

    @extend_schema(request=None, responses=ProductSerializer)
    @action(detail=True, methods=["post"])
    def archive(self, request: Request, pk: Any = None) -> Response:
        return self._set_archived(request, True)

    @extend_schema(request=None, responses=ProductSerializer)
    @action(detail=True, methods=["post"])
    def unarchive(self, request: Request, pk: Any = None) -> Response:
        return self._set_archived(request, False)

    @extend_schema(
        request=StockAdjustmentSerializer,
        responses={201: MovementSerializer},
        parameters=[OpenApiParameter("Idempotency-Key", str, OpenApiParameter.HEADER, required=False)],
    )
    @action(detail=True, methods=["post"])
    @idempotent
    def adjust(self, request: Request, pk: Any = None) -> Response:
        product = self.get_object()
        serializer = StockAdjustmentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        with transaction.atomic():
            movement = adjust_stock(
                organization_id=request_org_id(request),
                product_id=product.id,
                user=current_user(request),
                reason=data["reason"],
                note=data.get("note", ""),
                delta=data.get("delta"),
                counted_quantity=data.get("counted_quantity"),
            )
            audit.record(
                organization_id=product.organization_id,
                actor=current_user(request),
                action="stock.adjusted",
                entity_type="product",
                entity_id=product.id,
                summary=f"Adjusted {product.sku} by {movement.on_hand_delta:+d} ({data['reason']})",
                metadata={
                    "delta": movement.on_hand_delta,
                    "on_hand_after": movement.on_hand_after,
                    "reason": data["reason"],
                    "note": data.get("note", ""),
                },
                request=request,
            )
        return Response(MovementSerializer(movement).data, status=status.HTTP_201_CREATED)

    @extend_schema(responses=MovementSerializer(many=True))
    @action(detail=True, methods=["get"])
    def movements(self, request: Request, pk: Any = None) -> Response:
        product = self.get_object()
        qs = InventoryMovement.objects.filter(product=product).select_related("product", "created_by")
        page = self.paginate_queryset(qs)  # type: ignore[arg-type]
        return self.get_paginated_response(MovementSerializer(page, many=True).data)

    @extend_schema(responses={(200, "text/csv"): str})
    @action(detail=False, methods=["get"])
    def export(self, request: Request) -> HttpResponse:
        qs = self.filter_queryset(self.get_queryset())
        response = HttpResponse(csv_io.export_products(qs), content_type="text/csv; charset=utf-8")
        stamp = timezone.now().strftime("%Y%m%d")
        response["Content-Disposition"] = f'attachment; filename="stocksync-products-{stamp}.csv"'
        return response

    @extend_schema(
        request={"multipart/form-data": inline_serializer("CsvUpload", {"file": serializers.FileField()})},
        responses=inline_serializer(
            "CsvImportResult",
            {
                "created": serializers.IntegerField(),
                "updated": serializers.IntegerField(),
                "stock_changes": serializers.IntegerField(),
                "rows": serializers.IntegerField(),
            },
        ),
    )
    @action(detail=False, methods=["post"], url_path="import", parser_classes=[MultiPartParser, FormParser])
    def import_csv(self, request: Request) -> Response:
        upload = request.FILES.get("file")
        if upload is None:
            raise DomainError("Attach a CSV file in the 'file' field.", code="file_required")
        org = current_org(request)
        result = csv_io.import_products(
            organization_id=org.id,
            user=current_user(request),
            upload=upload,
            default_threshold=org.default_low_stock_threshold,
        )
        audit.record(
            organization_id=org.id,
            actor=current_user(request),
            action="product.imported",
            entity_type="product",
            summary=f"Imported {result['rows']} products from {upload.name} "
            f"({result['created']} new, {result['updated']} updated)",
            metadata=result,
            request=request,
        )
        return Response(result)


class MovementFilter(django_filters.FilterSet):
    product = django_filters.NumberFilter(field_name="product_id")
    movement_type = django_filters.ChoiceFilter(choices=MovementType.choices)
    date_from = django_filters.DateFilter(field_name="created_at", lookup_expr="date__gte")
    date_to = django_filters.DateFilter(field_name="created_at", lookup_expr="date__lte")

    class Meta:
        model = InventoryMovement
        fields = ["product", "movement_type", "date_from", "date_to"]


class MovementViewSet(TenantScopedMixin, mixins.ListModelMixin, viewsets.GenericViewSet[InventoryMovement]):
    serializer_class = MovementSerializer
    queryset = InventoryMovement.objects.select_related("product", "created_by")
    filterset_class = MovementFilter
    search_fields = ["product__name", "product__sku", "reference_label", "note"]
    ordering_fields = ["created_at"]

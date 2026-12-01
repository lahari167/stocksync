"""Dashboard and report metrics, computed from live database records.

Definitions:
* Revenue        = order subtotal (excluding tax) of *fulfilled* orders,
                   dated by ``fulfilled_at`` in the organization's timezone.
* COGS           = sum of quantity x unit cost captured on each order line
                   when the order was placed.
* Gross profit   = revenue - COGS.
* Inventory value = on-hand units x current unit cost (retail value uses
                   unit price) of non-archived products.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.db.models import Count, DecimalField, ExpressionWrapper, F, Q, Sum, Value
from django.db.models.functions import Coalesce, TruncDate, TruncMonth, TruncWeek
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.auth import current_org, request_org_id
from apps.core.exceptions import DomainError
from apps.core.permissions import RolePermission
from apps.inventory.models import Category, Product
from apps.orders.models import Order, OrderItem, OrderStatus
from apps.purchasing.models import PurchaseOrder, PurchaseOrderStatus

MONEY: DecimalField[Decimal, Decimal] = DecimalField(max_digits=16, decimal_places=2)
ZERO = Value(Decimal("0"), output_field=MONEY)
MAX_RANGE_DAYS = 731


def _tz(request: Request) -> ZoneInfo:
    try:
        return ZoneInfo(current_org(request).timezone or "UTC")
    except ZoneInfoNotFoundError:
        return ZoneInfo("UTC")


def _date_range(request: Request, default_days: int = 30) -> tuple[date, date, ZoneInfo]:
    tz = _tz(request)
    today = timezone.now().astimezone(tz).date()
    try:
        date_to = (
            date.fromisoformat(request.query_params.get("date_to", ""))
            if request.query_params.get("date_to")
            else today
        )
        date_from = (
            date.fromisoformat(request.query_params["date_from"])
            if request.query_params.get("date_from")
            else date_to - timedelta(days=default_days - 1)
        )
    except ValueError as exc:
        raise DomainError("Dates must use YYYY-MM-DD.", code="invalid_date", details=None) from exc
    if date_from > date_to:
        raise DomainError("date_from must be on or before date_to.", code="invalid_date_range")
    if (date_to - date_from).days > MAX_RANGE_DAYS:
        raise DomainError("Date ranges are limited to two years.", code="invalid_date_range")
    return date_from, date_to, tz


def _bounds(date_from: date, date_to: date, tz: ZoneInfo) -> tuple[datetime, datetime]:
    start = datetime.combine(date_from, datetime.min.time(), tzinfo=tz)
    end = datetime.combine(date_to + timedelta(days=1), datetime.min.time(), tzinfo=tz)
    return start, end


def _sales_totals(org_id: int, start: datetime, end: datetime) -> dict[str, Any]:
    agg = Order.objects.filter(
        organization_id=org_id,
        status=OrderStatus.FULFILLED,
        fulfilled_at__gte=start,
        fulfilled_at__lt=end,
    ).aggregate(
        revenue=Coalesce(Sum("subtotal"), ZERO),
        cost=Coalesce(Sum("total_cost"), ZERO),
        orders=Count("id"),
    )
    agg["profit"] = agg["revenue"] - agg["cost"]
    agg["average_order_value"] = (
        (agg["revenue"] / agg["orders"]).quantize(Decimal("0.01")) if agg["orders"] else Decimal("0.00")
    )
    agg["margin_percent"] = (
        float((agg["profit"] / agg["revenue"] * 100).quantize(Decimal("0.1"))) if agg["revenue"] else None
    )
    return {k: (str(v) if isinstance(v, Decimal) else v) for k, v in agg.items()}


class AnalyticsView(APIView):
    permission_classes = [RolePermission]
    role_rules = {"get": "staff"}


class OverviewView(AnalyticsView):
    @extend_schema(tags=["analytics"], responses=dict)
    def get(self, request: Request) -> Response:
        org_id = request_org_id(request)
        products = Product.objects.filter(organization_id=org_id, is_archived=False)
        available = F("on_hand") - F("reserved")
        inv = products.aggregate(
            cost_value=Coalesce(
                Sum(ExpressionWrapper(F("on_hand") * F("unit_cost"), output_field=MONEY)), ZERO
            ),
            retail_value=Coalesce(
                Sum(ExpressionWrapper(F("on_hand") * F("unit_price"), output_field=MONEY)), ZERO
            ),
            units_on_hand=Coalesce(Sum("on_hand"), 0),
            units_reserved=Coalesce(Sum("reserved"), 0),
            product_count=Count("id"),
            low_stock=Count(
                "id", filter=Q(on_hand__gt=F("reserved")) & Q(low_stock_threshold__gte=available)
            ),
            out_of_stock=Count("id", filter=Q(on_hand__lte=F("reserved"))),
        )
        tz = _tz(request)
        today = timezone.now().astimezone(tz).date()
        cur_start, cur_end = _bounds(today - timedelta(days=29), today, tz)
        prev_start, prev_end = _bounds(today - timedelta(days=59), today - timedelta(days=30), tz)
        orders = Order.objects.filter(organization_id=org_id).aggregate(
            pending=Count("id", filter=Q(status=OrderStatus.PENDING)),
            confirmed=Count("id", filter=Q(status=OrderStatus.CONFIRMED)),
        )
        pos = PurchaseOrder.objects.filter(organization_id=org_id).aggregate(
            open=Count(
                "id",
                filter=Q(status__in=[PurchaseOrderStatus.ORDERED, PurchaseOrderStatus.PARTIALLY_RECEIVED]),
            ),
            drafts=Count("id", filter=Q(status=PurchaseOrderStatus.DRAFT)),
        )
        return Response(
            {
                "inventory": {k: (str(v) if isinstance(v, Decimal) else v) for k, v in inv.items()},
                "sales_30d": _sales_totals(org_id, cur_start, cur_end),
                "sales_prev_30d": _sales_totals(org_id, prev_start, prev_end),
                "orders": orders,
                "purchase_orders": pos,
                "generated_at": timezone.now(),
            }
        )


class SalesTrendView(AnalyticsView):
    @extend_schema(
        tags=["analytics"],
        parameters=[
            OpenApiParameter("date_from", str),
            OpenApiParameter("date_to", str),
            OpenApiParameter("interval", str, enum=["day", "week", "month"]),
        ],
        responses=dict,
    )
    def get(self, request: Request) -> Response:
        date_from, date_to, tz = _date_range(request)
        interval = request.query_params.get("interval", "day")
        trunc = {"day": TruncDate, "week": TruncWeek, "month": TruncMonth}.get(interval)
        if trunc is None:
            raise DomainError("interval must be day, week or month.", code="invalid_interval")
        start, end = _bounds(date_from, date_to, tz)
        org_id = request_org_id(request)
        rows = (
            Order.objects.filter(
                organization_id=org_id,
                status=OrderStatus.FULFILLED,
                fulfilled_at__gte=start,
                fulfilled_at__lt=end,
            )
            .annotate(bucket=trunc("fulfilled_at", tzinfo=tz))
            .values("bucket")
            .annotate(revenue=Sum("subtotal"), cost=Sum("total_cost"), orders=Count("id"))
            .order_by("bucket")
        )
        by_bucket: dict[date, dict[str, Any]] = {}
        for row in rows:
            key = row["bucket"].date() if isinstance(row["bucket"], datetime) else row["bucket"]
            by_bucket[key] = row

        def bucket_start(d: date) -> date:
            if interval == "week":
                return d - timedelta(days=d.weekday())
            if interval == "month":
                return d.replace(day=1)
            return d

        series = []
        cursor = bucket_start(date_from)
        while cursor <= date_to:
            row = by_bucket.get(cursor, {})
            revenue = row.get("revenue") or Decimal("0")
            cost = row.get("cost") or Decimal("0")
            series.append(
                {
                    "period": cursor.isoformat(),
                    "revenue": str(revenue),
                    "cost": str(cost),
                    "profit": str(revenue - cost),
                    "orders": row.get("orders", 0),
                }
            )
            if interval == "day":
                cursor += timedelta(days=1)
            elif interval == "week":
                cursor += timedelta(days=7)
            else:
                cursor = (cursor.replace(day=28) + timedelta(days=4)).replace(day=1)

        return Response(
            {
                "date_from": date_from,
                "date_to": date_to,
                "interval": interval,
                "totals": _sales_totals(org_id, start, end),
                "series": series,
            }
        )


class TopProductsView(AnalyticsView):
    @extend_schema(
        tags=["analytics"],
        parameters=[
            OpenApiParameter("date_from", str),
            OpenApiParameter("date_to", str),
            OpenApiParameter("limit", int),
        ],
        responses=dict,
    )
    def get(self, request: Request) -> Response:
        date_from, date_to, tz = _date_range(request)
        start, end = _bounds(date_from, date_to, tz)
        try:
            limit = max(1, min(int(request.query_params.get("limit", 10)), 50))
        except ValueError:
            limit = 10
        rows = (
            OrderItem.objects.filter(
                order__organization_id=request_org_id(request),
                order__status=OrderStatus.FULFILLED,
                order__fulfilled_at__gte=start,
                order__fulfilled_at__lt=end,
            )
            .values("product_id", "product__name", "product__sku")
            .annotate(
                units=Sum("quantity"),
                revenue=Sum("line_total"),
                cost=Sum(ExpressionWrapper(F("quantity") * F("unit_cost"), output_field=MONEY)),
                orders=Count("order_id", distinct=True),
            )
            .order_by("-units", "-revenue")[:limit]
        )
        return Response(
            {
                "date_from": date_from,
                "date_to": date_to,
                "results": [
                    {
                        "product_id": r["product_id"],
                        "name": r["product__name"],
                        "sku": r["product__sku"],
                        "units": r["units"],
                        "orders": r["orders"],
                        "revenue": str(r["revenue"]),
                        "profit": str(r["revenue"] - r["cost"]),
                    }
                    for r in rows
                ],
            }
        )


class StockAlertsView(AnalyticsView):
    @extend_schema(tags=["analytics"], responses=dict)
    def get(self, request: Request) -> Response:
        rows = (
            Product.objects.filter(organization_id=request_org_id(request), is_archived=False)
            .annotate(available_qty=F("on_hand") - F("reserved"))
            .filter(available_qty__lte=F("low_stock_threshold"))
            .select_related("category")
            .order_by("available_qty", "name")[:50]
        )
        return Response(
            {
                "results": [
                    {
                        "id": p.id,
                        "name": p.name,
                        "sku": p.sku,
                        "category": p.category.name if p.category else None,
                        "available": p.available_qty,
                        "on_hand": p.on_hand,
                        "reserved": p.reserved,
                        "low_stock_threshold": p.low_stock_threshold,
                        "status": "out_of_stock" if p.available_qty <= 0 else "low_stock",
                    }
                    for p in rows
                ]
            }
        )


class CategoryBreakdownView(AnalyticsView):
    @extend_schema(tags=["analytics"], responses=dict)
    def get(self, request: Request) -> Response:
        org_id = request_org_id(request)
        active = Q(products__is_archived=False)
        rows = (
            Category.objects.filter(organization_id=org_id)
            .annotate(
                products_count=Count("products", filter=active),
                units=Coalesce(Sum("products__on_hand", filter=active), 0),
                value=Coalesce(
                    Sum(
                        ExpressionWrapper(
                            F("products__on_hand") * F("products__unit_cost"), output_field=MONEY
                        ),
                        filter=active,
                    ),
                    ZERO,
                ),
            )
            .order_by("-value")
        )
        uncategorized = Product.objects.filter(
            organization_id=org_id, is_archived=False, category__isnull=True
        ).aggregate(
            products_count=Count("id"),
            units=Coalesce(Sum("on_hand"), 0),
            value=Coalesce(Sum(ExpressionWrapper(F("on_hand") * F("unit_cost"), output_field=MONEY)), ZERO),
        )
        results = [
            {"category": c.name, "products": c.products_count, "units": c.units, "value": str(c.value)}
            for c in rows
        ]
        if uncategorized["products_count"]:
            results.append(
                {
                    "category": "Uncategorized",
                    "products": uncategorized["products_count"],
                    "units": uncategorized["units"],
                    "value": str(uncategorized["value"]),
                }
            )
        return Response({"results": results})

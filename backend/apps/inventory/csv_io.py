"""CSV import and export of the product catalog.

Import is all-or-nothing: every row is validated first and the whole file is
rejected with per-row errors if any row is invalid. Rows are upserted by SKU.
A ``quantity`` column sets the on-hand count; the difference from the current
count is written to the ledger as an ``import`` movement.
"""

from __future__ import annotations

import csv
import io
from decimal import Decimal, InvalidOperation
from typing import Any

from django.db import transaction

from apps.core.exceptions import DomainError

from .models import Category, MovementType, Product
from .services import apply_movement, lock_products

EXPORT_COLUMNS = [
    "sku",
    "name",
    "category",
    "barcode",
    "unit_price",
    "unit_cost",
    "low_stock_threshold",
    "on_hand",
    "reserved",
    "available",
    "sold",
    "description",
    "archived",
]
REQUIRED = {"sku", "name", "unit_price", "unit_cost"}
MAX_ROWS = 5000
MAX_BYTES = 2 * 1024 * 1024


def _formula_safe(value: str) -> str:
    """Prevent spreadsheet formula injection in exported cells."""
    return "'" + value if value[:1] in ("=", "+", "-", "@", "\t", "\r") else value


def export_products(queryset: Any) -> str:
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(EXPORT_COLUMNS)
    for p in queryset.select_related("category").iterator(chunk_size=500):
        writer.writerow(
            [
                _formula_safe(p.sku),
                _formula_safe(p.name),
                _formula_safe(p.category.name if p.category else ""),
                _formula_safe(p.barcode),
                p.unit_price,
                p.unit_cost,
                p.low_stock_threshold,
                p.on_hand,
                p.reserved,
                p.on_hand - p.reserved,
                p.sold,
                _formula_safe(p.description),
                "yes" if p.is_archived else "no",
            ]
        )
    return buffer.getvalue()


def _decimal(value: str, field: str, errors: list[str]) -> Decimal | None:
    try:
        d = Decimal(value.strip().replace(",", ""))
    except (InvalidOperation, AttributeError):
        errors.append(f"{field} must be a number")
        return None
    if d < 0:
        errors.append(f"{field} cannot be negative")
        return None
    return d.quantize(Decimal("0.01"))


def _int(value: str, field: str, errors: list[str]) -> int | None:
    try:
        n = int(value.strip())
    except (ValueError, AttributeError):
        errors.append(f"{field} must be a whole number")
        return None
    if n < 0:
        errors.append(f"{field} cannot be negative")
        return None
    return n


def import_products(
    *, organization_id: int, user: Any, upload: Any, default_threshold: int
) -> dict[str, Any]:
    if upload.size > MAX_BYTES:
        raise DomainError("File is larger than 2 MB.", code="file_too_large")
    try:
        text = upload.read().decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise DomainError("File must be UTF-8 encoded CSV.", code="invalid_encoding") from exc

    reader = csv.DictReader(io.StringIO(text))
    headers = {h.strip().lower() for h in (reader.fieldnames or [])}
    missing = REQUIRED - headers
    if missing:
        raise DomainError(
            f"Missing required columns: {', '.join(sorted(missing))}.",
            code="invalid_csv",
            details={
                "required": sorted(REQUIRED),
                "optional": ["category", "barcode", "low_stock_threshold", "quantity", "description"],
            },
        )

    parsed: list[dict[str, Any]] = []
    row_errors: list[dict[str, Any]] = []
    seen_skus: set[str] = set()
    for index, raw in enumerate(reader, start=2):
        if index - 1 > MAX_ROWS:
            raise DomainError(f"Import is limited to {MAX_ROWS} rows.", code="too_many_rows")
        row = {(k or "").strip().lower(): (v or "").strip() for k, v in raw.items()}
        if not any(row.values()):
            continue
        errors: list[str] = []
        sku = row.get("sku", "").upper()
        if not sku:
            errors.append("sku is required")
        elif sku in seen_skus:
            errors.append("duplicate sku in file")
        seen_skus.add(sku)
        if not row.get("name"):
            errors.append("name is required")
        price = _decimal(row.get("unit_price", ""), "unit_price", errors)
        cost = _decimal(row.get("unit_cost", ""), "unit_cost", errors)
        threshold = (
            _int(row["low_stock_threshold"], "low_stock_threshold", errors)
            if row.get("low_stock_threshold")
            else None
        )
        quantity = _int(row["quantity"], "quantity", errors) if row.get("quantity") else None
        if errors:
            row_errors.append({"row": index, "sku": sku, "errors": errors})
            continue
        parsed.append(
            {
                "sku": sku,
                "name": row["name"][:160],
                "category": row.get("category", "")[:80],
                "barcode": row.get("barcode", "")[:64],
                "description": row.get("description", ""),
                "unit_price": price,
                "unit_cost": cost,
                "low_stock_threshold": threshold,
                "quantity": quantity,
            }
        )

    if row_errors:
        raise DomainError(
            f"{len(row_errors)} row(s) have errors. Nothing was imported.",
            code="invalid_rows",
            details={"rows": row_errors[:100]},
        )
    if not parsed:
        raise DomainError("The file has no product rows.", code="empty_file")

    with transaction.atomic():
        categories = {c.name.lower(): c for c in Category.objects.filter(organization_id=organization_id)}
        for row in parsed:
            name = row["category"]
            if name and name.lower() not in categories:
                categories[name.lower()] = Category.objects.create(organization_id=organization_id, name=name)

        existing = {
            p.sku: p
            for p in Product.objects.filter(
                organization_id=organization_id, sku__in=[r["sku"] for r in parsed]
            )
        }
        barcodes = {r["barcode"]: r["sku"] for r in parsed if r["barcode"]}
        clash = (
            Product.objects.filter(organization_id=organization_id, barcode__in=list(barcodes))
            .exclude(sku__in=list(barcodes.values()))
            .values_list("barcode", flat=True)
        )
        if clash:
            raise DomainError(
                "Some barcodes already belong to other products.",
                code="invalid_rows",
                details={
                    "rows": [
                        {"row": None, "sku": barcodes[b], "errors": [f"barcode {b} in use"]} for b in clash
                    ]
                },
            )

        created = updated = 0
        for row in parsed:
            category = categories.get(row["category"].lower()) if row["category"] else None
            fields = {
                "name": row["name"],
                "category": category,
                "barcode": row["barcode"],
                "description": row["description"],
                "unit_price": row["unit_price"],
                "unit_cost": row["unit_cost"],
            }
            product = existing.get(row["sku"])
            if product is None:
                product = Product.objects.create(
                    organization_id=organization_id,
                    sku=row["sku"],
                    low_stock_threshold=row["low_stock_threshold"]
                    if row["low_stock_threshold"] is not None
                    else default_threshold,
                    **fields,
                )
                created += 1
            else:
                for key, value in fields.items():
                    setattr(product, key, value)
                if row["low_stock_threshold"] is not None:
                    product.low_stock_threshold = row["low_stock_threshold"]
                # Never write stock columns here: they may have changed since
                # this row was read, and only apply_movement may touch them.
                product.save(update_fields=[*fields, "low_stock_threshold", "updated_at"])
                updated += 1
            row["product_id"] = product.id

        stock_rows = [r for r in parsed if r["quantity"] is not None]
        locked = lock_products(organization_id, [r["product_id"] for r in stock_rows]) if stock_rows else {}
        stock_changes = 0
        for row in stock_rows:
            product = locked[row["product_id"]]
            delta = row["quantity"] - product.on_hand
            if delta == 0:
                continue
            if row["quantity"] < product.reserved:
                raise DomainError(
                    f"{product.sku}: quantity {row['quantity']} is below the {product.reserved} units reserved for orders.",
                    code="invalid_rows",
                    details={
                        "rows": [{"row": None, "sku": product.sku, "errors": ["quantity below reserved"]}]
                    },
                )
            apply_movement(
                product,
                movement_type=MovementType.IMPORT,
                user=user,
                on_hand_delta=delta,
                note="CSV import",
            )
            stock_changes += 1

    return {"created": created, "updated": updated, "stock_changes": stock_changes, "rows": len(parsed)}

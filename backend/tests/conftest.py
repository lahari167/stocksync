from __future__ import annotations

import itertools
from decimal import Decimal
from typing import Any

import pytest
from django.core.cache import cache
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.models import Organization, Role, User
from apps.inventory.models import Category, MovementType, Product
from apps.inventory.services import apply_movement, lock_products
from apps.purchasing.models import Supplier

_seq = itertools.count(1)


@pytest.fixture(autouse=True)
def _clear_cache() -> None:
    cache.clear()


def make_org(name: str | None = None) -> Organization:
    n = next(_seq)
    return Organization.objects.create(name=name or f"Org {n}", slug=f"org-{n}")


def make_user(org: Organization, role: str = Role.OWNER, email: str | None = None) -> User:
    n = next(_seq)
    return User.objects.create_user(
        email=email or f"user{n}@example.com",
        password="correct-horse-battery",
        full_name=f"User {n}",
        organization=org,
        role=role,
    )


def client_for(user: User) -> APIClient:
    client = APIClient()
    token = RefreshToken.for_user(user).access_token
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
    return client


def make_product(
    org: Organization,
    *,
    stock: int = 0,
    price: str = "10.00",
    cost: str = "4.00",
    sku: str | None = None,
    threshold: int = 5,
    category: Category | None = None,
) -> Product:
    from django.db import transaction

    n = next(_seq)
    product = Product.objects.create(
        organization=org,
        name=f"Product {n}",
        sku=sku or f"SKU-{n}",
        unit_price=Decimal(price),
        unit_cost=Decimal(cost),
        low_stock_threshold=threshold,
        category=category,
    )
    if stock:
        with transaction.atomic():
            locked = lock_products(org.id, [product.id])[product.id]
            apply_movement(locked, movement_type=MovementType.INITIAL, user=None, on_hand_delta=stock)
        product.refresh_from_db()
    return product


@pytest.fixture
def org() -> Organization:
    return make_org("Acme Retail")


@pytest.fixture
def owner(org: Organization) -> User:
    return make_user(org, Role.OWNER)


@pytest.fixture
def manager(org: Organization) -> User:
    return make_user(org, Role.MANAGER)


@pytest.fixture
def staff(org: Organization) -> User:
    return make_user(org, Role.STAFF)


@pytest.fixture
def owner_client(owner: User) -> APIClient:
    return client_for(owner)


@pytest.fixture
def manager_client(manager: User) -> APIClient:
    return client_for(manager)


@pytest.fixture
def staff_client(staff: User) -> APIClient:
    return client_for(staff)


@pytest.fixture
def supplier(org: Organization) -> Supplier:
    return Supplier.objects.create(organization=org, name="Cascade Ceramics", lead_time_days=5)


def order_payload(*lines: tuple[Product, int], **extra: Any) -> dict[str, Any]:
    return {
        "customer_name": "Olivia Chen",
        "customer_email": "olivia@example.com",
        "items": [{"product_id": p.id, "quantity": q} for p, q in lines],
        **extra,
    }

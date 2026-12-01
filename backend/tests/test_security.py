"""Role permissions, tenant isolation and authentication."""

from __future__ import annotations

import pytest
from rest_framework.test import APIClient

from apps.accounts.models import Role, User
from apps.audit.models import AuditLog
from apps.inventory.models import Category
from apps.purchasing.models import Supplier

from .conftest import client_for, make_org, make_product, make_user, order_payload

pytestmark = pytest.mark.django_db


# --- Authentication ---------------------------------------------------------


def test_register_creates_org_owner_and_sets_refresh_cookie():
    client = APIClient()
    res = client.post(
        "/api/auth/register",
        {
            "organization_name": "Corner Hardware",
            "full_name": "Jo Park",
            "email": "Jo@Example.com",
            "password": "a-secure-passphrase",
        },
        format="json",
    )
    assert res.status_code == 201
    assert res.data["access"]
    assert res.data["user"]["role"] == "owner"
    assert res.data["user"]["email"] == "jo@example.com"
    assert res.data["user"]["organization"]["onboarding_completed"] is False
    cookie = res.cookies["stocksync_refresh"]
    assert cookie["httponly"] and cookie["path"] == "/api/auth/"
    assert AuditLog.objects.filter(action="organization.created").exists()


def test_register_rejects_weak_password_and_duplicate_email(owner):
    client = APIClient()
    weak = client.post(
        "/api/auth/register",
        {"organization_name": "X", "full_name": "Y", "email": "new@example.com", "password": "12345678"},
        format="json",
    )
    assert weak.status_code == 400
    dup = client.post(
        "/api/auth/register",
        {"organization_name": "X", "full_name": "Y", "email": owner.email, "password": "another-good-one"},
        format="json",
    )
    assert dup.status_code == 400 and "email" in dup.data["error"]["details"]


def test_login_refresh_logout_flow(owner):
    client = APIClient()
    bad = client.post("/api/auth/login", {"email": owner.email, "password": "wrong"}, format="json")
    assert bad.status_code == 401 and bad.data["error"]["code"] == "invalid_credentials"

    ok = client.post(
        "/api/auth/login", {"email": owner.email.upper(), "password": "correct-horse-battery"}, format="json"
    )
    assert ok.status_code == 200

    no_header = client.post("/api/auth/refresh")
    assert no_header.status_code == 409 and no_header.data["error"]["code"] == "csrf_check_failed"

    refreshed = client.post("/api/auth/refresh", HTTP_X_REQUESTED_WITH="XMLHttpRequest")
    assert refreshed.status_code == 200 and refreshed.data["access"]

    me = APIClient()
    me.credentials(HTTP_AUTHORIZATION=f"Bearer {refreshed.data['access']}")
    assert me.get("/api/auth/me").data["email"] == owner.email

    out = client.post("/api/auth/logout", HTTP_X_REQUESTED_WITH="XMLHttpRequest")
    assert out.status_code == 204
    assert client.post("/api/auth/refresh", HTTP_X_REQUESTED_WITH="XMLHttpRequest").status_code == 401


def test_deactivated_user_loses_access(org, owner, owner_client):
    member = make_user(org, Role.STAFF)
    member_client = client_for(member)
    assert member_client.get("/api/products").status_code == 200
    owner_client.patch(f"/api/members/{member.id}", {"is_active": False}, format="json")
    assert member_client.get("/api/products").status_code == 401
    login = APIClient().post(
        "/api/auth/login", {"email": member.email, "password": "correct-horse-battery"}, format="json"
    )
    assert login.status_code == 401


def test_unauthenticated_requests_rejected():
    res = APIClient().get("/api/products")
    assert res.status_code == 401
    assert res.data["error"]["code"] == "not_authenticated"


def test_change_password(owner, owner_client):
    wrong = owner_client.post(
        "/api/auth/change-password",
        {"current_password": "nope", "new_password": "brand-new-secret"},
        format="json",
    )
    assert wrong.status_code == 400
    ok = owner_client.post(
        "/api/auth/change-password",
        {"current_password": "correct-horse-battery", "new_password": "brand-new-secret"},
        format="json",
    )
    assert ok.status_code == 200 and ok.data["access"]
    owner.refresh_from_db()
    assert owner.check_password("brand-new-secret")


# --- Role permissions -------------------------------------------------------


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("post", "/api/products", {"name": "x", "sku": "X", "unit_price": "1", "unit_cost": "1"}),
        ("post", "/api/categories", {"name": "C"}),
        ("post", "/api/suppliers", {"name": "S"}),
        ("get", "/api/audit-logs", None),
        ("get", "/api/members", None),
        ("patch", "/api/organization", {"name": "Hacked"}),
        (
            "post",
            "/api/members",
            {"email": "a@b.co", "full_name": "A", "role": "owner", "password": "long-enough-pw"},
        ),
    ],
)
def test_staff_forbidden_from_management_actions(staff_client, method, path, body):
    res = getattr(staff_client, method)(path, body, format="json")
    assert res.status_code == 403
    assert res.data["error"]["code"] == "permission_denied"


def test_staff_can_process_orders_but_not_cancel_or_adjust(org, staff_client):
    p = make_product(org, stock=5)
    order = staff_client.post("/api/orders", order_payload((p, 1)), format="json")
    assert order.status_code == 201
    assert staff_client.post(f"/api/orders/{order.data['id']}/confirm").status_code == 200
    assert staff_client.post(f"/api/orders/{order.data['id']}/cancel").status_code == 403
    adjust = staff_client.post(f"/api/products/{p.id}/adjust", {"delta": 1, "reason": "found"}, format="json")
    assert adjust.status_code == 403
    assert staff_client.post(f"/api/products/{p.id}/archive").status_code == 403


def test_manager_cannot_manage_members_or_org(manager_client):
    assert manager_client.get("/api/members").status_code == 200
    assert manager_client.patch("/api/organization", {"name": "X"}, format="json").status_code == 403
    res = manager_client.post(
        "/api/members",
        {"email": "x@y.co", "full_name": "X", "role": "staff", "password": "long-enough-pw"},
        format="json",
    )
    assert res.status_code == 403


def test_owner_manages_members_and_last_owner_is_protected(org, owner, owner_client):
    res = owner_client.post(
        "/api/members",
        {
            "email": "new.hire@example.com",
            "full_name": "New Hire",
            "role": "staff",
            "password": "long-enough-pw",
        },
        format="json",
    )
    assert res.status_code == 201
    promoted = owner_client.patch(f"/api/members/{res.data['id']}", {"role": "manager"}, format="json")
    assert promoted.data["role"] == "manager"
    assert AuditLog.objects.filter(action="user.updated").exists()

    self_demote = owner_client.patch(f"/api/members/{owner.id}", {"role": "staff"}, format="json")
    assert self_demote.status_code == 409 and self_demote.data["error"]["code"] == "self_change"

    other_owner = make_user(org, Role.OWNER)
    other_client = client_for(other_owner)
    assert (
        other_client.patch(f"/api/members/{owner.id}", {"role": "manager"}, format="json").status_code == 200
    )
    last = client_for(User.objects.get(pk=owner.pk))
    blocked = last.patch(f"/api/members/{other_owner.id}", {"role": "manager"}, format="json")
    assert blocked.status_code in (403, 409)


def test_role_change_takes_effect_immediately(org, owner_client):
    member = make_user(org, Role.MANAGER)
    member_client = client_for(member)
    assert member_client.get("/api/audit-logs").status_code == 200
    owner_client.patch(f"/api/members/{member.id}", {"role": "staff"}, format="json")
    assert member_client.get("/api/audit-logs").status_code == 403


# --- Tenant isolation -------------------------------------------------------


@pytest.fixture
def foreign():
    other = make_org("Rival Store")
    user = make_user(other, Role.OWNER)
    product = make_product(other, stock=10)
    category = Category.objects.create(organization=other, name="Secret")
    supplier = Supplier.objects.create(organization=other, name="Their Supplier")
    order = client_for(user).post("/api/orders", order_payload((product, 1)), format="json").data
    return {
        "org": other,
        "user": user,
        "product": product,
        "category": category,
        "supplier": supplier,
        "order": order,
    }


def test_cannot_read_other_org_records(owner_client, foreign):
    assert owner_client.get(f"/api/products/{foreign['product'].id}").status_code == 404
    assert owner_client.get(f"/api/orders/{foreign['order']['id']}").status_code == 404
    assert owner_client.get(f"/api/suppliers/{foreign['supplier'].id}").status_code == 404
    assert owner_client.get(f"/api/products/{foreign['product'].id}/movements").status_code == 404
    assert owner_client.get("/api/products").data["count"] == 0
    assert owner_client.get("/api/orders").data["count"] == 0
    assert owner_client.get("/api/movements").data["count"] == 0
    assert all(log["summary"] != "x" for log in owner_client.get("/api/audit-logs").data["results"])
    assert foreign["user"].email not in [m["email"] for m in owner_client.get("/api/members").data]


def test_cannot_write_other_org_records(owner_client, foreign):
    p = foreign["product"]
    assert owner_client.patch(f"/api/products/{p.id}", {"name": "pwned"}, format="json").status_code == 404
    assert (
        owner_client.post(
            f"/api/products/{p.id}/adjust", {"delta": -5, "reason": "lost"}, format="json"
        ).status_code
        == 404
    )
    assert owner_client.post(f"/api/orders/{foreign['order']['id']}/cancel").status_code == 404
    assert (
        owner_client.patch(f"/api/members/{foreign['user'].id}", {"role": "staff"}, format="json").status_code
        == 404
    )
    p.refresh_from_db()
    assert p.name != "pwned" and p.on_hand == 10 and p.reserved == 1


def test_cannot_reference_other_org_objects_in_payloads(org, owner_client, foreign):
    order = owner_client.post("/api/orders", order_payload((foreign["product"], 1)), format="json")
    assert order.status_code == 409 and order.data["error"]["code"] == "product_not_found"

    product = owner_client.post(
        "/api/products",
        {"name": "x", "sku": "X1", "unit_price": "1", "unit_cost": "1", "category": foreign["category"].id},
        format="json",
    )
    assert product.status_code == 400

    with_supplier = owner_client.post(
        "/api/products",
        {
            "name": "x",
            "sku": "X2",
            "unit_price": "1",
            "unit_cost": "1",
            "supplier_ids": [foreign["supplier"].id],
        },
        format="json",
    )
    assert with_supplier.status_code == 400

    mine = make_product(org)
    po = owner_client.post(
        "/api/purchase-orders",
        {
            "supplier_id": foreign["supplier"].id,
            "items": [{"product_id": mine.id, "quantity_ordered": 1, "unit_cost": "1"}],
        },
        format="json",
    )
    assert po.status_code == 409 and po.data["error"]["code"] == "supplier_not_found"


def test_idempotency_keys_are_scoped_per_org(org, owner_client, foreign):
    mine = make_product(org, stock=5)
    theirs_client = client_for(foreign["user"])
    a = owner_client.post(
        "/api/orders", order_payload((mine, 1)), format="json", HTTP_IDEMPOTENCY_KEY="same-key"
    )
    b = theirs_client.post(
        "/api/orders", order_payload((foreign["product"], 1)), format="json", HTTP_IDEMPOTENCY_KEY="same-key"
    )
    assert a.status_code == b.status_code == 201
    assert a.data["id"] != b.data["id"]
    assert "Idempotent-Replayed" not in b


def test_analytics_only_include_own_org(org, owner_client, foreign):
    data = owner_client.get("/api/analytics/overview").data
    assert data["inventory"]["product_count"] == 0
    assert data["orders"]["pending"] == 0


def test_invalid_ids_return_404_not_500(owner_client):
    assert owner_client.get("/api/products/not-a-number").status_code == 404
    assert owner_client.post("/api/orders/abc/confirm").status_code == 404


def test_password_change_revokes_other_sessions(owner):
    login = {"email": owner.email, "password": "correct-horse-battery"}
    this_device, other_device = APIClient(), APIClient()
    token = this_device.post("/api/auth/login", login, format="json").data["access"]
    old_access = other_device.post("/api/auth/login", login, format="json").data["access"]

    this_device.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
    changed = this_device.post(
        "/api/auth/change-password",
        {"current_password": "correct-horse-battery", "new_password": "brand-new-secret"},
        format="json",
    )
    assert changed.status_code == 200

    stale = APIClient()
    stale.credentials(HTTP_AUTHORIZATION=f"Bearer {old_access}")
    assert stale.get("/api/auth/me").status_code == 401
    xhr = {"HTTP_X_REQUESTED_WITH": "XMLHttpRequest"}
    assert other_device.post("/api/auth/refresh", **xhr).status_code == 401
    this_device.credentials()
    assert this_device.post("/api/auth/refresh", **xhr).status_code == 200


def test_demo_workspace_protects_shared_accounts(org, owner, owner_client):
    org.is_demo = True
    org.save(update_fields=["is_demo"])
    member = make_user(org, Role.STAFF)
    password = {"current_password": "correct-horse-battery", "new_password": "brand-new-secret"}
    new_member = {"email": "x@y.co", "full_name": "X", "role": "staff", "password": "long-enough-pw"}

    assert owner_client.post("/api/auth/change-password", password, format="json").status_code == 403
    assert owner_client.post("/api/members", new_member, format="json").status_code == 403
    deactivate = owner_client.patch(f"/api/members/{member.id}", {"is_active": False}, format="json")
    assert deactivate.status_code == 403
    member.refresh_from_db()
    assert member.is_active


def test_invalid_timezone_rejected(owner_client):
    res = owner_client.patch("/api/organization", {"timezone": "Mars/Olympus"}, format="json")
    assert res.status_code == 400

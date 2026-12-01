"""Typed accessors for the authenticated user.

Every view behind ``IsOrgMember`` has an authenticated user with an
organization; these helpers express that to the type checker.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, cast

if TYPE_CHECKING:
    from apps.accounts.models import Organization, User


def current_user(request: Any) -> User:
    return cast("User", request.user)


def current_org(request: Any) -> Organization:
    org = current_user(request).organization
    if org is None:  # pragma: no cover - guarded by IsOrgMember
        raise PermissionError("User has no organization")
    return org


def request_org_id(request: Any) -> int:
    value = current_user(request).organization_id
    if value is None:  # pragma: no cover - guarded by IsOrgMember
        raise PermissionError("User has no organization")
    return int(value)

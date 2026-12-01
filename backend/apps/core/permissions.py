"""Role-based access control.

Roles are ordered: staff < manager < owner. Views declare the minimum role per
action in ``role_rules``; anything not listed defaults to ``staff`` for safe
(read) methods and ``manager`` for writes. Permissions are always evaluated on
the server; the frontend only mirrors them for usability.
"""

from __future__ import annotations

from typing import Any

from rest_framework.permissions import SAFE_METHODS, BasePermission
from rest_framework.request import Request

ROLE_RANK = {"staff": 1, "manager": 2, "owner": 3}


def has_role(user: Any, minimum: str) -> bool:
    return bool(
        user
        and user.is_authenticated
        and user.organization_id
        and ROLE_RANK.get(user.role, 0) >= ROLE_RANK[minimum]
    )


class IsOrgMember(BasePermission):
    message = "You must belong to an organization to use this endpoint."

    def has_permission(self, request: Request, view: Any) -> bool:
        user = request.user
        return bool(user and user.is_authenticated and user.is_active and user.organization_id)


class RolePermission(IsOrgMember):
    message = "Your role does not allow this action."

    def has_permission(self, request: Request, view: Any) -> bool:
        if not super().has_permission(request, view):
            return False
        rules: dict[str, str] = getattr(view, "role_rules", {})
        action = getattr(view, "action", None) or (request.method or "get").lower()
        default = "staff" if request.method in SAFE_METHODS else "manager"
        minimum = rules.get(action, rules.get("*", default))
        return has_role(request.user, minimum)

from __future__ import annotations

from typing import Any

from django.db.models import QuerySet
from rest_framework.serializers import BaseSerializer

from .auth import request_org_id
from .permissions import RolePermission


class TenantScopedMixin:
    """Restricts every queryset to the caller's organization.

    Objects from other organizations are invisible (404), never forbidden
    (403), so the API does not leak which IDs exist elsewhere.
    """

    permission_classes: Any = [RolePermission]
    lookup_value_regex = r"\d+"
    request: Any

    def get_queryset(self) -> QuerySet[Any]:
        qs = super().get_queryset()  # type: ignore[misc]
        if getattr(self, "swagger_fake_view", False):
            return qs.none()
        return qs.filter(organization_id=request_org_id(self.request))

    def perform_create(self, serializer: BaseSerializer[Any]) -> None:
        serializer.save(organization_id=request_org_id(self.request))

    def get_serializer_context(self) -> dict[str, Any]:
        context: dict[str, Any] = super().get_serializer_context()  # type: ignore[misc]
        user = getattr(self.request, "user", None)
        context["organization_id"] = getattr(user, "organization_id", None)
        return context

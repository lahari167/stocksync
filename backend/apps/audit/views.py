from __future__ import annotations

import django_filters
from rest_framework import mixins, serializers, viewsets

from apps.core.mixins import TenantScopedMixin

from .models import AuditLog


class AuditLogSerializer(serializers.ModelSerializer[AuditLog]):
    actor_name = serializers.CharField(source="actor.full_name", read_only=True, default=None)

    class Meta:
        model = AuditLog
        fields = [
            "id",
            "action",
            "entity_type",
            "entity_id",
            "summary",
            "metadata",
            "actor",
            "actor_name",
            "actor_email",
            "ip_address",
            "created_at",
        ]
        read_only_fields = fields


class AuditLogFilter(django_filters.FilterSet):
    action = django_filters.CharFilter(field_name="action", lookup_expr="startswith")
    entity_type = django_filters.CharFilter()
    actor = django_filters.NumberFilter(field_name="actor_id")
    date_from = django_filters.DateFilter(field_name="created_at", lookup_expr="date__gte")
    date_to = django_filters.DateFilter(field_name="created_at", lookup_expr="date__lte")

    class Meta:
        model = AuditLog
        fields = ["action", "entity_type", "actor", "date_from", "date_to"]


class AuditLogViewSet(TenantScopedMixin, mixins.ListModelMixin, viewsets.GenericViewSet[AuditLog]):
    serializer_class = AuditLogSerializer
    queryset = AuditLog.objects.select_related("actor")
    filterset_class = AuditLogFilter
    search_fields = ["summary", "actor_email", "action"]
    ordering_fields = ["created_at"]
    role_rules = {"list": "manager"}

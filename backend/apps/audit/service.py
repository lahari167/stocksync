from __future__ import annotations

from typing import Any

from .models import AuditLog


def client_ip(request: Any) -> str | None:
    if request is None:
        return None
    forwarded = request.META.get("HTTP_X_FORWARDED_FOR", "")
    if forwarded:
        return forwarded.split(",")[0].strip() or None
    return request.META.get("REMOTE_ADDR") or None


def record(
    *,
    organization_id: int,
    actor: Any,
    action: str,
    entity_type: str,
    entity_id: Any = "",
    summary: str,
    metadata: dict[str, Any] | None = None,
    request: Any = None,
) -> AuditLog:
    """Write one audit entry. Call inside the same transaction as the change so
    the entry exists if and only if the change was committed."""
    actor_obj = actor if getattr(actor, "is_authenticated", False) else None
    return AuditLog.objects.create(
        organization_id=organization_id,
        actor=actor_obj,
        actor_email=getattr(actor_obj, "email", "") or "",
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id or ""),
        summary=summary[:255],
        metadata=metadata or {},
        ip_address=client_ip(request),
    )

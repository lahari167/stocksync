"""``Idempotency-Key`` support for mutating endpoints.

Usage::

    @idempotent
    def create(self, request, *args, **kwargs): ...

Flow:
1. Insert an ``IdempotencyRecord`` for (organization, key) inside the request
   transaction. A concurrent duplicate blocks on the unique index until the
   first transaction commits or rolls back.
2. If the insert conflicts, the stored response is replayed with the header
   ``Idempotent-Replayed: true``. Reusing a key with a different payload is
   rejected with 422.
3. If the handler fails, the transaction rolls back and the key is released so
   the client can retry.
"""

from __future__ import annotations

import functools
import hashlib
import json
from collections.abc import Callable
from typing import Any

from django.core.serializers.json import DjangoJSONEncoder
from django.db import IntegrityError, transaction
from rest_framework.request import Request
from rest_framework.response import Response

from .auth import current_user, request_org_id
from .models import IdempotencyRecord

HEADER = "HTTP_IDEMPOTENCY_KEY"


def _hash_request(request: Request) -> str:
    try:
        body = json.dumps(request.data, sort_keys=True, cls=DjangoJSONEncoder, default=str)
    except TypeError:
        body = ""
    raw = f"{request.method}:{request.path}:{body}"
    return hashlib.sha256(raw.encode()).hexdigest()


def _error(code: str, message: str, status: int) -> Response:
    return Response({"error": {"code": code, "message": message, "details": None}}, status=status)


def _replay(record: IdempotencyRecord, request_hash: str) -> Response:
    if record.request_hash != request_hash:
        return _error(
            "idempotency_key_reused",
            "This Idempotency-Key was already used with a different request.",
            422,
        )
    if record.status_code is None:
        return _error("idempotency_in_progress", "A request with this key is still in progress.", 409)
    response = Response(record.response_body, status=record.status_code)
    response["Idempotent-Replayed"] = "true"
    return response


def idempotent(handler: Callable[..., Response]) -> Callable[..., Response]:
    @functools.wraps(handler)
    def wrapper(view: Any, request: Request, *args: Any, **kwargs: Any) -> Response:
        key = request.META.get(HEADER, "").strip()
        if not key:
            return handler(view, request, *args, **kwargs)
        if len(key) > 128:
            return _error("invalid_idempotency_key", "Idempotency-Key must be at most 128 characters.", 400)

        org_id = request_org_id(request)
        request_hash = _hash_request(request)
        with transaction.atomic():
            try:
                with transaction.atomic():
                    record = IdempotencyRecord.objects.create(
                        organization_id=org_id,
                        user=current_user(request),
                        key=key,
                        method=request.method or "",
                        path=request.path[:255],
                        request_hash=request_hash,
                    )
            except IntegrityError:
                existing = IdempotencyRecord.objects.get(organization_id=org_id, key=key)
                return _replay(existing, request_hash)

            # An exception here propagates out of the atomic block, rolling back
            # the record so the key is released; DRF then renders the error.
            response = handler(view, request, *args, **kwargs)
            if response.status_code >= 400:
                transaction.set_rollback(True)
                return response
            record.status_code = response.status_code
            record.response_body = json.loads(json.dumps(response.data, cls=DjangoJSONEncoder))
            record.save(update_fields=["status_code", "response_body"])
            return response

    return wrapper

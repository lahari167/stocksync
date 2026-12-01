"""Authentication, organization and team management endpoints.

Token strategy:
* Short-lived access token (JSON body) kept in memory by the SPA and sent as
  ``Authorization: Bearer``.
* Long-lived refresh token in an ``HttpOnly; SameSite=Lax`` cookie scoped to
  ``/api/auth/``; JavaScript can never read it. Refresh/logout additionally
  require an ``X-Requested-With`` header, which a cross-site form cannot set,
  as CSRF defence.
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

from django.conf import settings
from django.contrib.auth import authenticate
from django.db import transaction
from django.utils.text import slugify
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.throttling import BaseThrottle, ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.settings import api_settings
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.utils import get_md5_hash_password

from apps.audit import service as audit
from apps.core.auth import current_org, current_user, request_org_id
from apps.core.exceptions import DomainError
from apps.core.permissions import RolePermission

from .models import Organization, Role, User
from .serializers import (
    ChangePasswordSerializer,
    LoginSerializer,
    MemberCreateSerializer,
    MemberUpdateSerializer,
    MeSerializer,
    OrganizationSerializer,
    RegisterSerializer,
    UserSerializer,
)

AuthResponse = inline_serializer(
    "AuthResponse", fields={"access": serializers.CharField(), "user": MeSerializer()}
)


def _unique_slug(name: str) -> str:
    base = slugify(name)[:120] or "org"
    slug, n = base, 2
    while Organization.objects.filter(slug=slug).exists():
        slug, n = f"{base}-{n}", n + 1
    return slug


def _issue_tokens(user: User, status_code: int = status.HTTP_200_OK) -> Response:
    refresh = RefreshToken.for_user(user)
    response = Response(
        {"access": str(refresh.access_token), "user": MeSerializer(user).data}, status=status_code
    )
    response.set_cookie(
        settings.AUTH_COOKIE_NAME,
        str(refresh),
        max_age=int(settings.SIMPLE_JWT["REFRESH_TOKEN_LIFETIME"].total_seconds()),  # type: ignore[attr-defined]
        httponly=True,
        secure=settings.AUTH_COOKIE_SECURE,
        samesite="Lax",
        path=settings.AUTH_COOKIE_PATH,
    )
    return response


def _require_xhr(request: Request) -> None:
    if request.META.get("HTTP_X_REQUESTED_WITH", "").lower() != "xmlhttprequest":
        raise DomainError("Missing X-Requested-With header.", code="csrf_check_failed")


def _block_in_demo(request: Request) -> None:
    """The demo workspace has public credentials; visitors must not be able to
    lock each other out by changing passwords or team membership."""
    if current_org(request).is_demo:
        raise PermissionDenied("This is disabled in the shared demo workspace.")


class AuthThrottleMixin:
    throttle_classes: Sequence[type[BaseThrottle]] = [ScopedRateThrottle]
    throttle_scope = "auth"


class RegisterView(AuthThrottleMixin, APIView):
    permission_classes = [AllowAny]
    authentication_classes: list[Any] = []

    @extend_schema(request=RegisterSerializer, responses={201: AuthResponse}, tags=["auth"])
    def post(self, request: Request) -> Response:
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        with transaction.atomic():
            org = Organization.objects.create(
                name=data["organization_name"], slug=_unique_slug(data["organization_name"])
            )
            user = User.objects.create_user(
                email=data["email"],
                password=data["password"],
                full_name=data["full_name"],
                organization=org,
                role=Role.OWNER,
            )
            audit.record(
                organization_id=org.id,
                actor=user,
                action="organization.created",
                entity_type="organization",
                entity_id=org.id,
                summary=f"Organization {org.name} registered",
                request=request,
            )
        return _issue_tokens(user, status.HTTP_201_CREATED)


class LoginView(AuthThrottleMixin, APIView):
    permission_classes = [AllowAny]
    authentication_classes: list[Any] = []

    @extend_schema(request=LoginSerializer, responses={200: AuthResponse}, tags=["auth"])
    def post(self, request: Request) -> Response:
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = authenticate(
            request,
            email=serializer.validated_data["email"].lower(),
            password=serializer.validated_data["password"],
        )
        if user is None or not user.is_active or not user.organization_id:
            return Response(
                {
                    "error": {
                        "code": "invalid_credentials",
                        "message": "Email or password is incorrect.",
                        "details": None,
                    }
                },
                status=status.HTTP_401_UNAUTHORIZED,
            )
        from django.contrib.auth.models import update_last_login

        update_last_login(User, user)
        return _issue_tokens(user)  # type: ignore[arg-type]


class RefreshView(APIView):
    permission_classes = [AllowAny]
    authentication_classes: list[Any] = []

    @extend_schema(request=None, responses={200: AuthResponse}, tags=["auth"])
    def post(self, request: Request) -> Response:
        _require_xhr(request)
        raw = request.COOKIES.get(settings.AUTH_COOKIE_NAME)
        unauthorized = Response(
            {
                "error": {
                    "code": "not_authenticated",
                    "message": "Session expired. Sign in again.",
                    "details": None,
                }
            },
            status=status.HTTP_401_UNAUTHORIZED,
        )
        if not raw:
            return unauthorized
        try:
            token = RefreshToken(raw)  # type: ignore[arg-type]
            user = User.objects.select_related("organization").get(pk=token["user_id"])
        except (TokenError, User.DoesNotExist, KeyError):
            unauthorized.delete_cookie(settings.AUTH_COOKIE_NAME, path=settings.AUTH_COOKIE_PATH)
            return unauthorized
        if token.get(api_settings.REVOKE_TOKEN_CLAIM) != get_md5_hash_password(user.password):
            unauthorized.delete_cookie(settings.AUTH_COOKIE_NAME, path=settings.AUTH_COOKIE_PATH)
            return unauthorized
        if not user.is_active or not user.organization_id:
            unauthorized.delete_cookie(settings.AUTH_COOKIE_NAME, path=settings.AUTH_COOKIE_PATH)
            return unauthorized
        return Response({"access": str(token.access_token), "user": MeSerializer(user).data})


class LogoutView(APIView):
    permission_classes = [AllowAny]
    authentication_classes: list[Any] = []

    @extend_schema(request=None, responses={204: None}, tags=["auth"])
    def post(self, request: Request) -> Response:
        _require_xhr(request)
        response = Response(status=status.HTTP_204_NO_CONTENT)
        response.delete_cookie(settings.AUTH_COOKIE_NAME, path=settings.AUTH_COOKIE_PATH, samesite="Lax")
        return response


class MeView(APIView):
    @extend_schema(responses=MeSerializer, tags=["auth"])
    def get(self, request: Request) -> Response:
        return Response(MeSerializer(current_user(request)).data)

    @extend_schema(request=MeSerializer, responses=MeSerializer, tags=["auth"])
    def patch(self, request: Request) -> Response:
        serializer = MeSerializer(current_user(request), data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class ChangePasswordView(APIView):
    @extend_schema(request=ChangePasswordSerializer, responses={200: AuthResponse}, tags=["auth"])
    def post(self, request: Request) -> Response:
        _block_in_demo(request)
        serializer = ChangePasswordSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        user = current_user(request)
        with transaction.atomic():
            user.set_password(serializer.validated_data["new_password"])
            user.save(update_fields=["password"])
            audit.record(
                organization_id=request_org_id(request),
                actor=user,
                action="user.password_changed",
                entity_type="user",
                entity_id=user.id,
                summary=f"{user.email} changed their password",
                request=request,
            )
        return _issue_tokens(user)


class OrganizationView(APIView):
    permission_classes = [RolePermission]
    role_rules = {"get": "staff", "patch": "owner"}

    @extend_schema(responses=OrganizationSerializer, tags=["organization"])
    def get(self, request: Request) -> Response:
        return Response(OrganizationSerializer(current_org(request)).data)

    @extend_schema(request=OrganizationSerializer, responses=OrganizationSerializer, tags=["organization"])
    def patch(self, request: Request) -> Response:
        org = current_org(request)
        serializer = OrganizationSerializer(org, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        changed = {k: str(v) for k, v in serializer.validated_data.items() if getattr(org, k) != v}
        with transaction.atomic():
            serializer.save()
            if changed:
                audit.record(
                    organization_id=org.id,
                    actor=current_user(request),
                    action="organization.updated",
                    entity_type="organization",
                    entity_id=org.id,
                    summary=f"Updated organization settings: {', '.join(sorted(changed))}",
                    metadata={"changes": changed},
                    request=request,
                )
        return Response(serializer.data)


class MemberViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet[User]):
    """Team members of the caller's organization. Owners manage; managers read."""

    serializer_class = UserSerializer
    permission_classes = [RolePermission]
    role_rules = {"list": "manager", "retrieve": "manager", "create": "owner", "partial_update": "owner"}
    pagination_class = None
    http_method_names = ["get", "post", "patch"]

    queryset = User.objects.none()
    lookup_value_regex = r"\d+"

    def get_queryset(self) -> Any:
        if getattr(self, "swagger_fake_view", False):
            return User.objects.none()
        return User.objects.filter(organization_id=request_org_id(self.request)).order_by("date_joined")

    @extend_schema(request=MemberCreateSerializer, responses={201: UserSerializer}, tags=["members"])
    def create(self, request: Request) -> Response:
        _block_in_demo(request)
        serializer = MemberCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        with transaction.atomic():
            user = User.objects.create_user(
                email=data["email"],
                password=data["password"],
                full_name=data["full_name"],
                role=data["role"],
                organization_id=request_org_id(request),
            )
            audit.record(
                organization_id=request_org_id(request),
                actor=current_user(request),
                action="user.created",
                entity_type="user",
                entity_id=user.id,
                summary=f"Added {user.email} as {user.role}",
                request=request,
            )
        return Response(UserSerializer(user).data, status=status.HTTP_201_CREATED)

    @extend_schema(request=MemberUpdateSerializer, responses=UserSerializer, tags=["members"])
    def partial_update(self, request: Request, pk: Any = None) -> Response:
        member = self.get_object()
        _block_in_demo(request)
        serializer = MemberUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if member.pk == current_user(request).pk and (
            data.get("role", member.role) != member.role or data.get("is_active") is False
        ):
            raise DomainError("You cannot change your own role or deactivate yourself.", code="self_change")
        with transaction.atomic():
            # Serialize owner changes so two concurrent demotions cannot leave
            # the organization without an active owner.
            Organization.objects.select_for_update().get(pk=request_org_id(request))
            changes: dict[str, Any] = {}
            for field, value in data.items():
                if getattr(member, field) != value:
                    changes[field] = {"from": getattr(member, field), "to": value}
                    setattr(member, field, value)
            if member.role != Role.OWNER or not member.is_active:
                remaining = (
                    User.objects.filter(
                        organization_id=request_org_id(request), role=Role.OWNER, is_active=True
                    )
                    .exclude(pk=member.pk)
                    .count()
                )
                if remaining == 0:
                    raise DomainError("An organization needs at least one active owner.", code="last_owner")
            member.save()
            if changes:
                audit.record(
                    organization_id=request_org_id(request),
                    actor=current_user(request),
                    action="user.updated",
                    entity_type="user",
                    entity_id=member.id,
                    summary=f"Updated {member.email}: "
                    + ", ".join(f"{k} {v['from']} → {v['to']}" for k, v in changes.items()),
                    metadata={k: {"from": str(v["from"]), "to": str(v["to"])} for k, v in changes.items()},
                    request=request,
                )
        return Response(UserSerializer(member).data)


class CompleteOnboardingView(APIView):
    permission_classes = [RolePermission]
    role_rules = {"post": "owner"}

    @extend_schema(request=None, responses=OrganizationSerializer, tags=["organization"])
    def post(self, request: Request) -> Response:
        org = current_org(request)
        org.onboarding_completed = True
        org.save(update_fields=["onboarding_completed", "updated_at"])
        return Response(OrganizationSerializer(org).data)

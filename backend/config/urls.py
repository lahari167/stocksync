from django.db import connection
from django.http import HttpRequest, JsonResponse
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularRedocView, SpectacularSwaggerView
from rest_framework.routers import DefaultRouter

from apps.accounts import views as accounts
from apps.analytics import views as analytics
from apps.audit.views import AuditLogViewSet
from apps.inventory.views import CategoryViewSet, MovementViewSet, ProductViewSet
from apps.orders.views import OrderViewSet
from apps.purchasing.views import PurchaseOrderViewSet, SupplierViewSet

router = DefaultRouter(trailing_slash=False)
router.register("categories", CategoryViewSet, basename="category")
router.register("products", ProductViewSet, basename="product")
router.register("movements", MovementViewSet, basename="movement")
router.register("orders", OrderViewSet, basename="order")
router.register("suppliers", SupplierViewSet, basename="supplier")
router.register("purchase-orders", PurchaseOrderViewSet, basename="purchase-order")
router.register("audit-logs", AuditLogViewSet, basename="audit-log")
router.register("members", accounts.MemberViewSet, basename="member")


def health(_request: HttpRequest) -> JsonResponse:
    with connection.cursor() as cursor:
        cursor.execute("SELECT 1")
    return JsonResponse({"status": "ok"})


urlpatterns = [
    path("api/health", health),
    path("api/auth/register", accounts.RegisterView.as_view()),
    path("api/auth/login", accounts.LoginView.as_view()),
    path("api/auth/refresh", accounts.RefreshView.as_view()),
    path("api/auth/logout", accounts.LogoutView.as_view()),
    path("api/auth/me", accounts.MeView.as_view()),
    path("api/auth/change-password", accounts.ChangePasswordView.as_view()),
    path("api/organization", accounts.OrganizationView.as_view()),
    path("api/organization/complete-onboarding", accounts.CompleteOnboardingView.as_view()),
    path("api/analytics/overview", analytics.OverviewView.as_view()),
    path("api/analytics/sales", analytics.SalesTrendView.as_view()),
    path("api/analytics/top-products", analytics.TopProductsView.as_view()),
    path("api/analytics/stock-alerts", analytics.StockAlertsView.as_view()),
    path("api/analytics/categories", analytics.CategoryBreakdownView.as_view()),
    path("api/schema", SpectacularAPIView.as_view(), name="schema"),
    path("api/docs", SpectacularSwaggerView.as_view(url_name="schema")),
    path("api/redoc", SpectacularRedocView.as_view(url_name="schema")),
    path("api/", include(router.urls)),
]

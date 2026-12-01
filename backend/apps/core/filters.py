from __future__ import annotations

import re
from typing import Any

from rest_framework.filters import SearchFilter

REFERENCE = re.compile(r"^(?:SO|PO)-0*(\d+)$", re.IGNORECASE)


class ReferenceSearchFilter(SearchFilter):
    """Lets users search by the printed document reference as well as the number."""

    def get_search_terms(self, request: Any) -> list[str]:
        return [REFERENCE.sub(r"\1", term) for term in super().get_search_terms(request)]

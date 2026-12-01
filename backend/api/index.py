"""Vercel Python runtime entrypoint.

Vercel looks for a WSGI callable named ``app`` in this module. Every request is
rewritten here by ``vercel.json``; Django handles routing from that point on.
"""

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

from django.core.wsgi import get_wsgi_application

app = get_wsgi_application()

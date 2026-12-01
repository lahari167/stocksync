"""Prepare a throwaway database and serve the API for Playwright.

Creates the database named in DATABASE_URL if needed, migrates, reseeds the
demo organization and runs the development server on the given port.
"""

from __future__ import annotations

import os
import sys
from urllib.parse import urlsplit

import psycopg


def ensure_database(url: str) -> None:
    name = urlsplit(url).path.lstrip("/")
    if not name.endswith("_e2e"):
        raise SystemExit("e2e_server.py only runs against a database whose name ends in _e2e")
    admin = urlsplit(url)._replace(path="/postgres").geturl()
    with psycopg.connect(admin, autocommit=True) as conn:
        exists = conn.execute("SELECT 1 FROM pg_database WHERE datname = %s", [name]).fetchone()
        if not exists:
            conn.execute(psycopg.sql.SQL("CREATE DATABASE {}").format(psycopg.sql.Identifier(name)))


def main() -> None:
    port = sys.argv[1] if len(sys.argv) > 1 else "8724"
    ensure_database(os.environ["DATABASE_URL"])
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
    import django
    from django.core.management import call_command

    django.setup()
    call_command("migrate", verbosity=0)
    call_command("seed_demo", "--reset", verbosity=0)
    call_command("runserver", port, use_reloader=False)


if __name__ == "__main__":
    main()

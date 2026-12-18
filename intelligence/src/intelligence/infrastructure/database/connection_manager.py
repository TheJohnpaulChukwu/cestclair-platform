"""Dedicated connection lifecycle for serial worker sessions."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import psycopg

from intelligence.config.app_config import APP_CONFIG


@asynccontextmanager
async def open_connection(
    conninfo: str,
) -> AsyncIterator[psycopg.AsyncConnection[tuple[object, ...]]]:
    """Close on every exit and translate operational failures for the retry loop."""
    try:
        async with await psycopg.AsyncConnection.connect(
            conninfo,
            autocommit=True,
            connect_timeout=APP_CONFIG.connect_seconds,
            options=f"-c statement_timeout={APP_CONFIG.statement_ms}",
        ) as connection:
            yield connection
    except psycopg.OperationalError:
        raise ConnectionError("queue unavailable") from None

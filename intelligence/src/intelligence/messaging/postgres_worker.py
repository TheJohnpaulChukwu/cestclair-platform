"""Wire the PostgreSQL connection lifetime to the worker supervisor."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import psycopg

from intelligence.messaging.manager import Decode, Manager
from intelligence.messaging.postgres_queue import PostgresQueue
from intelligence.messaging.worker import supervise


async def run_worker(conninfo: str, decode: Decode) -> None:
    """Start one foreground worker with injected credentials and a cooperative decoder."""

    @asynccontextmanager
    async def session() -> AsyncIterator[Manager]:
        try:
            async with await psycopg.AsyncConnection.connect(
                conninfo,
                autocommit=True,
                connect_timeout=5,
                options="-c statement_timeout=5000",
            ) as connection:
                yield Manager(PostgresQueue(connection), decode)
        except psycopg.OperationalError:
            raise ConnectionError("queue unavailable") from None

    await supervise(session)

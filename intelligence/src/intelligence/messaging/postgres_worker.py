"""Wire the PostgreSQL connection lifetime to the worker supervisor."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from intelligence.infrastructure.database.connection_manager import open_connection
from intelligence.messaging.manager import Decode, Manager
from intelligence.messaging.postgres_queue import PostgresQueue
from intelligence.messaging.worker import supervise


async def run_worker(conninfo: str, decode: Decode) -> None:
    """Start one foreground worker with injected credentials and a cooperative decoder."""

    @asynccontextmanager
    async def session() -> AsyncIterator[Manager]:
        async with open_connection(conninfo) as connection:
            yield Manager(PostgresQueue(connection), decode)

    await supervise(session)

"""Wire the PostgreSQL connection lifetime to the worker supervisor."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from intelligence.infrastructure.database.connection_manager import open_connection
from intelligence.messaging.job_manager import DecodeJob, JobManager
from intelligence.messaging.postgres_job_queue import PostgresJobQueue
from intelligence.messaging.worker_supervisor import supervise_worker


async def run_worker(conninfo: str, decode: DecodeJob) -> None:
    """Start one foreground worker with injected credentials and a cooperative decoder."""

    @asynccontextmanager
    async def session() -> AsyncIterator[JobManager]:
        async with open_connection(conninfo) as connection:
            yield JobManager(PostgresJobQueue(connection), decode)

    await supervise_worker(session)

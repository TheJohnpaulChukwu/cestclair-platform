"""Exercise polling and shutdown independently of transport and operating system."""

import asyncio
import unittest
from unittest.mock import AsyncMock

from intelligence.messaging.job_manager import JobManager
from intelligence.messaging.worker_supervisor import OpenJobManager, poll_for_jobs


class WorkerSupervisorTests(unittest.IsolatedAsyncioTestCase):
    """Prove bounded recovery and orderly shutdown between claims.

    @author Johnpaul Chukwu
    @Date 2026-12-17
    """

    async def test_reconnect(self) -> None:
        """Recover from an outage, wait when idle and stop after active work."""
        stop = asyncio.Event()
        manager = AsyncMock(spec=JobManager)
        calls = 0

        async def cycle() -> bool:
            nonlocal calls
            calls += 1
            if calls == 1:
                raise ConnectionError
            if calls == 2:
                return False
            stop.set()
            return True

        manager.process_next_job.side_effect = cycle
        session = AsyncMock()
        session.__aenter__.return_value = manager
        await asyncio.wait_for(
            poll_for_jobs(lambda: session, stop, idle_seconds=0.001), 1
        )
        self.assertEqual(calls, 3)
        self.assertEqual(session.__aexit__.await_count, 2)

    async def test_shutdown(self) -> None:
        """Interrupt a long idle wait without another claim."""
        stop = asyncio.Event()
        manager = AsyncMock(spec=JobManager)
        manager.process_next_job.return_value = False
        session = AsyncMock()
        session.__aenter__.return_value = manager
        asyncio.get_running_loop().call_later(0.01, stop.set)
        await asyncio.wait_for(poll_for_jobs(lambda: session, stop, idle_seconds=60), 1)
        manager.process_next_job.assert_awaited_once()

    async def test_grace_expiry(self) -> None:
        """Cancel a stalled worker after the grace period and close its session."""
        from unittest.mock import patch

        from intelligence.messaging.worker_supervisor import supervise_worker

        loop = asyncio.get_running_loop()
        manager = AsyncMock(spec=JobManager)
        session = AsyncMock()
        session.__aenter__.return_value = manager

        async def stalled() -> bool:
            shutdown = install.call_args.args[1]
            shutdown()
            shutdown()
            await asyncio.Event().wait()
            return True

        manager.process_next_job.side_effect = stalled
        with (
            patch.object(loop, "add_signal_handler") as install,
            patch.object(loop, "remove_signal_handler") as remove,
            self.assertRaises(asyncio.CancelledError),
        ):
            await asyncio.wait_for(
                supervise_worker(lambda: session, grace_seconds=0.005), 1
            )
        session.__aexit__.assert_awaited_once()
        self.assertEqual(remove.call_count, 2)

    async def test_database_outage(self) -> None:
        """Treat disconnects as recoverable and avoid exposing connection details."""
        from unittest.mock import patch

        import psycopg

        from intelligence.messaging import postgres_worker

        async def decoder(claim: object) -> bytes:
            raise AssertionError("decoder should remain idle")

        stop = asyncio.Event()

        async def disconnected(*args: object, **kwargs: object) -> None:
            stop.set()
            raise psycopg.OperationalError("sensitive connection detail")

        async def run(open_manager: OpenJobManager) -> None:
            await poll_for_jobs(open_manager, stop)

        with (
            patch.object(psycopg.AsyncConnection, "connect", side_effect=disconnected),
            patch.object(postgres_worker, "supervise_worker", side_effect=run),
            self.assertLogs(level="WARNING") as logs,
        ):
            await postgres_worker.run_worker("", decoder)
        self.assertNotIn("sensitive", str(logs.output))

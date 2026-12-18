"""Worker lifetime, cancellation and safe terminal replies."""

import asyncio
import unittest
from unittest.mock import AsyncMock

from intelligence.messaging.claim import Claim
from intelligence.messaging.frame_codec import encode_frame, parse_frame
from intelligence.messaging.manager import Manager
from intelligence.messaging.queue import Queue

IDS = {"job": "a" * 32, "source": "b" * 32, "attempt": "c" * 32}
BASE = {"version": 1, **IDS}
JOB = Claim(
    IDS,
    encode_frame(
        {**BASE, "type": "job", "format": "pdf", "storageKey": "f" * 32}, IDS, "job"
    ),
    4102444800000,
    5,
)
REPLY = encode_frame({**BASE, "type": "error", "code": "encrypted"}, IDS, "reply")


class ManagerTests(unittest.IsolatedAsyncioTestCase):
    """Check that only valid work can finish and idle work costs no decode.

    @author Johnpaul Chukwu
    @Date 2026-12-17
    """

    def setUp(self) -> None:
        """Give each test one lease and an independent queue."""
        self.queue = AsyncMock(spec=Queue)
        self.queue.claim.return_value = JOB
        self.queue.finish.return_value = True
        self.decode = AsyncMock(return_value=REPLY)
        self.manager = Manager(self.queue, self.decode)

    async def test_idle_and_complete(self) -> None:
        """An idle poll does no work. A valid terminal error is durable."""
        self.queue.claim.return_value = None
        self.assertFalse(await self.manager.run_once())
        self.decode.assert_not_called()
        self.queue.claim.return_value = JOB
        self.assertTrue(await self.manager.run_once())
        self.queue.finish.assert_awaited_once_with(JOB, REPLY)

    async def test_invalid(self) -> None:
        """Poison inputs and invalid replies become fixed terminal errors."""
        for claim in [JOB._replace(frame=b"bad"), JOB]:
            self.queue.claim.return_value = claim
            self.decode.return_value = b"private data"
            await self.manager.run_once()
            raw = self.queue.finish.await_args.args[1]
            self.assertEqual(parse_frame(raw, IDS, "reply")["code"], "unreadable")
        self.decode.assert_awaited_once()

    async def test_transient(self) -> None:
        """Leave bounded retry scheduling to the queue."""
        self.decode.side_effect = TimeoutError
        await self.manager.run_once()
        self.queue.finish.assert_awaited_once_with(JOB, None)

    async def test_lease_loss(self) -> None:
        """Stop slow work after a renewal fails, even after a successful renewal."""
        stopped = asyncio.Event()

        async def slow(claim: Claim) -> bytes:
            try:
                await asyncio.Event().wait()
            finally:
                stopped.set()
            return REPLY

        self.decode.side_effect = slow
        self.queue.renew.side_effect = [True, False]
        self.assertFalse(await asyncio.wait_for(self.manager.run_once(), 1))
        self.assertTrue(stopped.is_set())
        self.queue.finish.assert_not_called()

    async def test_expired(self) -> None:
        """Do not start a decode after the absolute cutoff."""
        self.queue.claim.return_value = JOB._replace(deadline_ms=1)
        self.assertFalse(await self.manager.run_once())
        self.decode.assert_not_called()
        self.queue.finish.assert_not_called()

    async def test_cleanup_failure_on_lease_loss(self) -> None:
        """A rejected renewal must not suppress an uncertain decoder shutdown."""

        async def slow(claim: Claim) -> bytes:
            try:
                await asyncio.Event().wait()
            except asyncio.CancelledError:
                raise RuntimeError("decoder cleanup uncertain") from None
            return REPLY

        self.decode.side_effect = slow
        self.queue.renew.return_value = False
        with self.assertRaisesRegex(RuntimeError, "cleanup uncertain"):
            await asyncio.wait_for(self.manager.run_once(), 1)
        self.queue.finish.assert_not_called()

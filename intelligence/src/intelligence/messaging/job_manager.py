"""Supervise a single asynchronous extraction attempt."""

import asyncio
import time
from collections.abc import Callable, Coroutine

from intelligence.messaging.extraction_frame_codec import encode_frame, parse_frame
from intelligence.messaging.job_claim import JobClaim
from intelligence.messaging.job_queue import JobQueue

type DecodeJob = Callable[[JobClaim], Coroutine[object, object, bytes]]


class JobManager:
    """Supervise one decoder at a time without holding a database transaction.

    The queue owns durable deadlines and retry counts. Local cancellation only
    limits wasted work. A lost finish acknowledgement must propagate to the caller.

    @author Johnpaul Chukwu
    @Date 2026-12-17
    """

    def __init__(self, queue: JobQueue, decode: DecodeJob) -> None:
        """Inject the queue and cooperative decoder."""
        self._queue = queue
        self._decode = decode

    async def process_next_job(self) -> bool:
        """Return whether the queue accepted a completion or a retry request."""
        claim = await self._queue.claim()
        if claim is None or claim.deadline_ms <= time.time() * 1000:
            return False
        try:
            parse_frame(claim.frame, claim.identity, "job")
        except ValueError:
            return await self._reject(claim)
        heartbeat = claim.heartbeat_ms / 1000
        task = asyncio.create_task(self._decode(claim))
        try:
            while not task.done():
                remaining = claim.deadline_ms / 1000 - time.time()
                if remaining <= 0:
                    return False
                done, _ = await asyncio.wait([task], timeout=min(remaining, heartbeat))
                if not done and (
                    remaining <= heartbeat or not await self._queue.renew_lease(claim)
                ):
                    return False
            try:
                reply = task.result()
                parse_frame(reply, claim.identity, "reply")
            except ValueError:
                return await self._reject(claim)
            except OSError:
                return await self._queue.settle_attempt(claim, None)
            return await self._queue.settle_attempt(claim, reply)
        finally:
            task.cancel()
            # Lease loss discards a reply, but a failed teardown must stop polling.
            (outcome,) = await asyncio.gather(task, return_exceptions=True)
            if isinstance(outcome, RuntimeError):
                raise outcome

    async def _reject(self, claim: JobClaim) -> bool:
        """Return only a fixed code, never a diagnostic or invalid payload."""
        reply = encode_frame(
            {"version": 1, **claim.identity, "type": "error", "code": "unreadable"},
            claim.identity,
            "reply",
        )
        return await self._queue.settle_attempt(claim, reply)

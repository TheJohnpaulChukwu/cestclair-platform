"""Supervise a single asynchronous extraction attempt."""

import asyncio
import time
from collections.abc import Callable, Coroutine

from intelligence.messaging.claim import Claim
from intelligence.messaging.frame_codec import encode_frame, parse_frame
from intelligence.messaging.queue import Queue

type Decode = Callable[[Claim], Coroutine[object, object, bytes]]


class Manager:
    """Supervise one decoder at a time without holding a database transaction.

    The queue owns durable deadlines and retry counts. Local cancellation only
    limits wasted work. A lost finish acknowledgement must propagate to the caller.

    @author Johnpaul Chukwu
    @Date 2026-12-17
    """

    def __init__(self, queue: Queue, decode: Decode, *, heartbeat: float = 10) -> None:
        """Inject the queue, cooperative decoder and heartbeat interval in seconds."""
        self._queue = queue
        self._decode = decode
        self._heartbeat = heartbeat

    async def run_once(self) -> bool:
        """Return whether the queue accepted a completion or a retry request."""
        claim = await self._queue.claim()
        if claim is None or claim.deadline_ms <= time.time() * 1000:
            return False
        try:
            parse_frame(claim.frame, claim.identity, "job")
        except ValueError:
            return await self._reject(claim)
        task = asyncio.create_task(self._decode(claim))
        try:
            while not task.done():
                remaining = claim.deadline_ms / 1000 - time.time()
                if remaining <= 0:
                    return False
                done, _ = await asyncio.wait(
                    [task], timeout=min(remaining, self._heartbeat)
                )
                if not done and (
                    remaining <= self._heartbeat or not await self._queue.renew(claim)
                ):
                    return False
            try:
                reply = task.result()
                parse_frame(reply, claim.identity, "reply")
            except ValueError:
                return await self._reject(claim)
            except OSError:
                return await self._queue.finish(claim, None)
            return await self._queue.finish(claim, reply)
        finally:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)

    async def _reject(self, claim: Claim) -> bool:
        """Return only a fixed code, never a diagnostic or invalid payload."""
        reply = encode_frame(
            {"version": 1, **claim.identity, "type": "error", "code": "unreadable"},
            claim.identity,
            "reply",
        )
        return await self._queue.finish(claim, reply)

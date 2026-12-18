"""Queue contract."""

from typing import Protocol

from intelligence.messaging.claim import Claim


class Queue(Protocol):
    """Manager-only operations. Reject stale attempts at the durable boundary.

    @author Johnpaul Chukwu
    @Date 2026-12-17
    """

    async def claim(self) -> Claim | None:
        """Lease the next available job."""
        ...

    async def renew(self, claim: Claim) -> bool:
        """Extend an active lease."""
        ...

    async def finish(self, claim: Claim, reply: bytes | None) -> bool:
        """Store a reply or request a bounded retry with None for a live claim."""
        ...

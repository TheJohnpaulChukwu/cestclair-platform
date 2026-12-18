"""Queue contract."""

from typing import Protocol

from intelligence.messaging.job_claim import JobClaim


class JobQueue(Protocol):
    """Manager-only operations. Reject stale attempts at the durable boundary.

    @author Johnpaul Chukwu
    @Date 2026-12-17
    """

    async def claim(self) -> JobClaim | None:
        """Lease the next available job."""
        ...

    async def renew_lease(self, claim: JobClaim) -> bool:
        """Extend an active lease."""
        ...

    async def settle_attempt(self, claim: JobClaim, reply: bytes | None) -> bool:
        """Store a reply or request a bounded retry with None for a live claim."""
        ...

"""Queue contract."""

from typing import Protocol

from intelligence.messaging.claim import Claim


class Queue(Protocol):
    """Manager-only operations. Reject stale attempts at the durable boundary.

    @author Johnpaul Chukwu
    @Date 2026-12-17
    """

    def claim(self) -> Claim | None:
        """Lease the next available job."""
        ...

    def renew(self, claim: Claim) -> bool:
        """Extend an active lease."""
        ...

    def finish(self, claim: Claim, reply: bytes) -> bool:
        """Publish only for the active attempt."""
        ...

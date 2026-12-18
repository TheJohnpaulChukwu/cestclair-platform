"""Source store contract."""

from contextlib import AbstractContextManager
from typing import BinaryIO, Protocol

from intelligence.messaging.job_claim import JobClaim


class SourceStore(Protocol):
    """The manager resolves one active claim to a read-only source.

    @author Johnpaul Chukwu
    @Date 2026-12-17
    """

    def open_source(self, claim: JobClaim) -> AbstractContextManager[BinaryIO]:
        """Open the claimed source read-only."""
        ...

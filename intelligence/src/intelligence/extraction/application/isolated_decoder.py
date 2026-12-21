"""Adapt a byte-only decoder to the worker's claim contract."""

import asyncio
import hashlib
from collections.abc import Awaitable, Callable

from intelligence.config.app_config import APP_CONFIG
from intelligence.extraction.ports.source_store import SourceStore
from intelligence.messaging.extraction_frame_codec import bind_reply
from intelligence.messaging.job_claim import JobClaim


class IsolatedDecoder:
    """Keep identifiers and source handles on the manager side of the boundary.

    @author Johnpaul Chukwu
    @Date 2026-12-17
    """

    def __init__(
        self, store: SourceStore, run: Callable[[bytes], Awaitable[bytes]]
    ) -> None:
        """Allow only one active decode per serial worker."""
        self._store = store
        self._run = run
        self._slot = asyncio.Lock()

    async def __call__(self, claim: JobClaim) -> bytes:
        """Send a bounded snapshot without a mount, key or claim token."""
        if self._slot.locked():
            raise OSError("decoder busy")
        async with self._slot:
            if not 0 < claim.expected_bytes <= APP_CONFIG.source_bytes:
                raise OSError("invalid receipt size")
            # Never reopen the path after verification. A changed source follows
            # the bounded I/O retry policy and cannot produce a ready reply.
            try:
                with self._store.open_source(claim) as source:
                    snapshot = source.read(claim.expected_bytes + 1)
            except ValueError:
                raise OSError("invalid staged source") from None
            digest = hashlib.sha256(claim.receipt_owner.encode() + b"\0")
            digest.update(snapshot)
            if (
                len(snapshot) != claim.expected_bytes
                or digest.hexdigest() != claim.fingerprint
            ):
                raise OSError("staged source mismatch")
            payload = await self._run(snapshot)
            return bind_reply(payload, claim.identity)

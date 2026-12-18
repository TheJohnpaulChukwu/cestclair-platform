"""PostgreSQL implementation of the worker's queue port."""

from psycopg import AsyncConnection

from intelligence.messaging.extraction_frame_codec import encode_frame
from intelligence.messaging.job_claim import JobClaim


class PostgresJobQueue:
    """Lease and settle jobs through restricted database functions.

    Each operation commits independently before returning control to the manager.
    The caller owns the dedicated connection and handles any connection failure.

    @author Johnpaul Chukwu
    @Date 2026-12-17
    """

    def __init__(self, connection: AsyncConnection[tuple[object, ...]]) -> None:
        """Reject transactional connections to avoid locking through decoding."""
        if not connection.autocommit:
            raise ValueError("autocommit required")
        self._db = connection

    async def claim(self) -> JobClaim | None:
        """Bind a fresh v1 frame to the identifiers returned by PostgreSQL."""
        cursor = await self._db.execute(
            "select c.*,delivery.heartbeat_ms() from delivery.claim() c"
        )
        row = await cursor.fetchone()
        if row is None:
            return None
        (
            job,
            source,
            attempt,
            key,
            kind,
            deadline,
            owner,
            size,
            fingerprint,
            heartbeat,
        ) = row
        identity = {
            name: str(value).replace("-", "")
            for name, value in zip(
                ("job", "source", "attempt"), (job, source, attempt), strict=True
            )
        }
        if type(deadline) is not int:
            raise ValueError("invalid deadline")
        if type(heartbeat) is not int or heartbeat <= 0:
            raise ValueError("invalid heartbeat")
        if (
            not isinstance(owner, str)
            or not owner
            or type(size) is not int
            or not isinstance(fingerprint, str)
        ):
            raise ValueError("invalid receipt")
        frame = encode_frame(
            {
                "version": 1,
                **identity,
                "type": "job",
                "storageKey": key,
                "format": kind,
            },
            identity,
            "job",
        )
        return JobClaim(identity, frame, deadline, heartbeat, owner, size, fingerprint)

    async def renew_lease(self, claim: JobClaim) -> bool:
        """Extend a current attempt without moving its absolute deadline."""
        cursor = await self._db.execute(
            "select delivery.renew(%s,%s)",
            (claim.identity["job"], claim.identity["attempt"]),
        )
        return await cursor.fetchone() == (True,)

    async def settle_attempt(self, claim: JobClaim, reply: bytes | None) -> bool:
        """Accept bytes or schedule a retry only while the lease is current."""
        cursor = await self._db.execute(
            "select delivery.finish(%s,%s,%s)",
            (claim.identity["job"], claim.identity["attempt"], reply),
        )
        return await cursor.fetchone() == (True,)

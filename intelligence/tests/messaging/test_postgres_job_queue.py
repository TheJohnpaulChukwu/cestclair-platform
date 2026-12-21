"""Exercise PostgreSQL adapter mapping without requiring a database in Python CI."""

import unittest
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

from psycopg import AsyncConnection

from intelligence.messaging.extraction_frame_codec import parse_frame
from intelligence.messaging.postgres_job_queue import PostgresJobQueue


class PostgresJobQueueTests(unittest.IsolatedAsyncioTestCase):
    """Check connection lifetime, binding and failure handling.

    @author Johnpaul Chukwu
    @Date 2026-12-17
    """

    def setUp(self) -> None:
        """Model individual autocommitted query responses."""
        self.db = Mock(spec=AsyncConnection, autocommit=True)
        self.cursor = AsyncMock()
        self.db.execute.return_value = self.cursor
        self.queue = PostgresJobQueue(self.db)

    async def test_claim(self) -> None:
        """Preserve UUIDs, refuse invalid metadata and handle an empty poll."""
        job, source, attempt = uuid4(), uuid4(), uuid4()
        row = (job, source, attempt, "a" * 32, "png")
        self.cursor.fetchone.side_effect = [
            None,
            (*row, None, "fixture", 1, "b" * 64, 5000),
            (*row, 123, "fixture", 1, "b" * 64, 0),
            (*row, 123, "fixture", 1, "b" * 64, 5000),
            (True,),
            (False,),
        ]
        self.assertIsNone(await self.queue.claim())
        with self.assertRaisesRegex(ValueError, "invalid deadline"):
            await self.queue.claim()
        with self.assertRaisesRegex(ValueError, "invalid heartbeat"):
            await self.queue.claim()
        claim = await self.queue.claim()
        if claim is None:
            self.fail("claim lost")
        ids = {"job": job.hex, "source": source.hex, "attempt": attempt.hex}
        self.assertEqual(claim.identity, ids)
        self.assertEqual(parse_frame(claim.frame, ids, "job")["format"], "png")
        self.assertEqual(
            (claim.receipt_owner, claim.expected_bytes, claim.fingerprint),
            ("fixture", 1, "b" * 64),
        )
        self.assertEqual(claim.deadline_ms, 123)
        self.assertEqual(claim.heartbeat_ms, 5000)
        self.assertTrue(await self.queue.renew_lease(claim))
        self.assertEqual(self.db.execute.await_args.args[1], (job.hex, attempt.hex))
        self.assertFalse(await self.queue.settle_attempt(claim, None))
        self.assertEqual(
            self.db.execute.await_args.args[1], (job.hex, attempt.hex, None)
        )

    def test_transactional(self) -> None:
        """Never hold an implicit transaction across decoding."""
        self.db.autocommit = False
        with self.assertRaisesRegex(ValueError, "autocommit required"):
            PostgresJobQueue(self.db)

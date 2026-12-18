"""Exercise the real manager against the disposable integration socket."""

import asyncio
import sys

import psycopg

from intelligence.messaging.claim import Claim
from intelligence.messaging.frame_codec import encode_frame
from intelligence.messaging.manager import Manager
from intelligence.messaging.postgres_queue import PostgresQueue


async def dummy(claim: Claim) -> bytes:
    """Produce deterministic invented evidence without touching source storage."""
    return encode_frame(
        {
            "version": 1,
            **claim.identity,
            "type": "result",
            "engine": "dummy",
            "pages": 1,
            "gaps": [],
            "rows": [
                {
                    "page": 1,
                    "box": [0, 0, 100, 100],
                    "amount": "5.00",
                    "issues": ["date", "description", "direction"],
                }
            ],
        },
        claim.identity,
        "reply",
    )


async def main() -> None:
    """Run one claim and check the empty queue after completion."""
    async with await psycopg.AsyncConnection.connect(
        host=sys.argv[1],
        port=5432,
        user="manager",
        dbname="cestclair_test",
        autocommit=True,
        connect_timeout=3,
    ) as conn:
        manager = Manager(PostgresQueue(conn), dummy)
        if not await manager.run_once() or await manager.run_once():
            raise AssertionError("unexpected delivery count")


if __name__ == "__main__":
    asyncio.run(main())

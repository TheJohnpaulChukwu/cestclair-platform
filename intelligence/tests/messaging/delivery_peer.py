"""Exercise the real manager against the disposable integration socket."""

import asyncio
import signal
import sys

import psycopg

from intelligence.messaging.claim import Claim
from intelligence.messaging.frame_codec import encode_frame
from intelligence.messaging.postgres_worker import run_worker


async def dummy(claim: Claim) -> bytes:
    """Produce deterministic invented evidence without touching source storage."""
    # A real termination signal during decode must still allow durable finish.
    signal.raise_signal(signal.SIGTERM)
    await asyncio.sleep(0)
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
    """Drain the active attempt on SIGTERM using the real process supervisor."""
    conninfo = psycopg.conninfo.make_conninfo(
        host=sys.argv[1], port=5432, user="manager", dbname="cestclair_test"
    )
    await run_worker(conninfo, dummy)


if __name__ == "__main__":
    asyncio.run(main())

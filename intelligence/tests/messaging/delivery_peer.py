"""Exercise the real manager against the disposable integration socket."""

import asyncio
import json
import shlex
import signal
import sys
from pathlib import Path

import psycopg

from intelligence.extraction.application.isolated_decoder import IsolatedDecoder
from intelligence.extraction.infrastructure.local_source_store import LocalSourceStore
from intelligence.messaging.extraction_frame_codec import encode_frame
from intelligence.messaging.job_claim import JobClaim
from intelligence.messaging.postgres_worker import run_worker
from tests.extraction.podman_rehearsal import probe


async def dummy(claim: JobClaim) -> bytes:
    """Use the container only for the explicit synthetic rehearsal."""
    # A real termination signal during decode must still allow durable finish.
    signal.raise_signal(signal.SIGTERM)
    await asyncio.sleep(0)
    body = {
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
    }
    if len(sys.argv) == 3:
        body["engine"] = "isolated"
        payload = shlex.quote(json.dumps(body, separators=(",", ":")))
        # Only the test constant is embedded. The assigned PDF arrives on stdin.
        run = probe(f"""[ "$(cat)" = '%PDF-' ]
printf '%s' {payload}""")
        return await IsolatedDecoder(
            LocalSourceStore(Path(sys.argv[2]).resolve()), run
        )(claim)
    return encode_frame(
        {"version": 1, **claim.identity, **body},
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

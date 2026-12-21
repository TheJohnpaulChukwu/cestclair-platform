"""Run the restricted synthetic digital PDF rehearsal. No OCR or user inputs."""

import asyncio
import hashlib
import json
import sys
from io import BytesIO
from pathlib import Path

import psycopg

from intelligence.extraction.application.isolated_decoder import IsolatedDecoder
from intelligence.extraction.domain.region_evidence import RegionEvidence
from intelligence.extraction.infrastructure.local_source_store import LocalSourceStore
from intelligence.extraction.infrastructure.pdfplumber_extractor import (
    PdfplumberExtractor,
)
from intelligence.financial_layout.recognition import recognize_page
from intelligence.infrastructure.database.connection_manager import open_connection
from intelligence.messaging.document_reply import document_reply
from intelligence.messaging.job_manager import JobManager
from intelligence.messaging.postgres_job_queue import PostgresJobQueue
from tests.corpus.oracle import ROOT


async def frozen_pdf(snapshot: bytes) -> bytes:
    """Check the pinned corpus independently of receipt integrity before parsing."""
    manifest = (ROOT / "hashes.json").read_bytes()
    if (
        hashlib.sha256(manifest).hexdigest()
        != "114c48f1a1d2f040221baaac7527182b2cc2da72df4fee4dddb465e12944ce21"
    ):
        raise ValueError("manifest changed")
    hashes: dict[str, str] = json.loads(manifest)
    allowed = {
        hashes[name]
        for name in ("chequing.pdf", "missing.pdf", "card.pdf", "encrypted.pdf")
    }
    if hashlib.sha256(snapshot).hexdigest() not in allowed:
        raise ValueError("unknown fixture")
    try:
        pdf = PdfplumberExtractor().extract(BytesIO(snapshot))
    except ValueError as refusal:
        if refusal.args == ("encrypted",):
            return b'{"type":"error","code":"encrypted"}'
        raise
    layouts = []
    for page in pdf.pages:
        if page.requires_ocr:
            raise ValueError("digital only")
        regions = tuple(RegionEvidence(word, "embedded") for word in page.words)
        layouts.append(
            recognize_page(
                page.number, regions, unreadable=bool(page.unpositioned_text)
            )
        )
    return document_reply(layouts, "pdfplumber-0.11.9", pdf.pagination)


async def main() -> None:
    """Process five slots through the normal claim and completion contracts."""
    host = Path(sys.argv[1])
    if not host.is_absolute():
        raise ValueError("local socket required")
    conninfo = psycopg.conninfo.make_conninfo(
        host=str(host), port=5432, user="manager", dbname="cestclair_test"
    )
    decoder = IsolatedDecoder(LocalSourceStore(Path(sys.argv[2]).resolve()), frozen_pdf)
    async with open_connection(conninfo) as db:
        manager = JobManager(PostgresJobQueue(db), decoder)
        for _ in range(5):
            if not await manager.process_next_job():
                raise RuntimeError("incomplete rehearsal")


if __name__ == "__main__":
    asyncio.run(main())

"""Check that independent providers agree on evidence and delivery types."""

from collections.abc import Iterable
from typing import get_type_hints

from intelligence.extraction.domain.region import Region
from intelligence.extraction.ports.ocr_engine import OCR
from intelligence.extraction.ports.pdf_extractor import PDF
from intelligence.extraction.ports.source_store import SourceStore
from intelligence.messaging.claim import Claim
from intelligence.messaging.queue import Queue


def test_provider_types() -> None:
    """Require common region coordinates and the same claim across providers."""
    for method in (OCR.recognize, PDF.regions):
        if get_type_hints(method)["return"] != Iterable[Region]:
            raise AssertionError("provider changed evidence type")
    for claim_method in (Queue.renew, Queue.finish, SourceStore.open_source):
        if get_type_hints(claim_method)["claim"] is not Claim:
            raise AssertionError("provider changed delivery type")

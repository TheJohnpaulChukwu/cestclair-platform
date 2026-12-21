"""Check that independent providers agree on evidence and delivery types."""

from collections.abc import Iterable
from typing import get_type_hints

from intelligence.extraction.domain.extracted_text_region import ExtractedTextRegion
from intelligence.extraction.ports.ocr_engine import OCREngine
from intelligence.extraction.ports.pdf_extractor import PDFExtractor
from intelligence.extraction.ports.source_store import SourceStore
from intelligence.messaging.job_claim import JobClaim
from intelligence.messaging.job_queue import JobQueue


def test_provider_types() -> None:
    """Require common region coordinates and the same claim across providers."""
    for method in (OCREngine.recognize, PDFExtractor.regions):
        if get_type_hints(method)["return"] != Iterable[ExtractedTextRegion]:
            raise AssertionError("provider changed evidence type")
    for claim_method in (
        JobQueue.renew_lease,
        JobQueue.settle_attempt,
        SourceStore.open_source,
    ):
        if get_type_hints(claim_method)["claim"] is not JobClaim:
            raise AssertionError("provider changed delivery type")

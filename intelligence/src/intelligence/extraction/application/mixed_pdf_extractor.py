"""Route each physical page using one immutable input and a per-attempt budget."""

from collections.abc import Callable
from io import BytesIO

from intelligence.config.app_config import APP_CONFIG
from intelligence.extraction.application.page_reconciliation import (
    page_reading,
    reconcile_page,
)
from intelligence.extraction.domain.decode_budget import DecodeBudget
from intelligence.extraction.domain.extracted_text_region import ExtractedTextRegion
from intelligence.extraction.domain.pdf_evidence import PDFEvidence
from intelligence.extraction.ports.ocr_engine import OCREngine
from intelligence.extraction.ports.pdf_extractor import PDFExtractor
from intelligence.extraction.ports.pdf_renderer import PDFRenderer


class MixedPDFExtractor:
    """Expose counts during processing and return evidence only on completion.

    @author Johnpaul Chukwu
    @Date 2026-12-20
    """

    def __init__(
        self, pdf: PDFExtractor, renderer: PDFRenderer, ocr: OCREngine
    ) -> None:
        """Use the same OCR contract as screenshot recognition."""
        self._pdf = pdf
        self._renderer = renderer
        self._ocr = ocr

    def extract(
        self, snapshot: bytes, progress: Callable[[int, int], None]
    ) -> PDFEvidence:
        """Discard local results on interruption so retries start at page one."""
        with BytesIO(snapshot) as source:
            pages = self._pdf.extract(source).pages
        budget = DecodeBudget(len(pages))
        remaining = APP_CONFIG.pdf_word_limit - sum(
            len(p.words) + len(p.unpositioned_text) for p in pages
        )
        completed = []
        for page in pages:
            readings: list[ExtractedTextRegion] = []
            if page.requires_ocr:
                with self._renderer.render(snapshot, page, budget) as (image, crop):
                    for line in self._ocr.recognize(image):
                        remaining -= 1
                        if remaining < 0:
                            raise ValueError("OCR evidence limit")
                        readings.append(page_reading(line, crop))
            completed.append(reconcile_page(page, readings))
            progress(len(completed), len(pages))
        return PDFEvidence(tuple(completed))

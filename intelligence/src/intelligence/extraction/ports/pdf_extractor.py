"""Pdf extractor contract."""

from collections.abc import Iterable
from typing import BinaryIO, Protocol

from intelligence.extraction.domain.digital_pdf import DigitalPDF
from intelligence.extraction.domain.extracted_text_region import ExtractedTextRegion


class PDFExtractor(Protocol):
    """Read digital evidence independently of raster rendering.

    @author Johnpaul Chukwu
    @Date 2026-12-17
    """

    def page_count(self, source: BinaryIO) -> int:
        """Count pages before processing."""
        ...

    def regions(self, source: BinaryIO, page: int) -> Iterable[ExtractedTextRegion]:
        """Read embedded text and coordinates."""
        ...

    def extract(self, source: BinaryIO) -> DigitalPDF:
        """Read a complete document in one pass without publishing partial pages."""
        ...

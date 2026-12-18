"""Pdf extractor contract."""

from collections.abc import Iterable
from contextlib import AbstractContextManager
from typing import BinaryIO, Protocol

from intelligence.extraction.domain.extracted_text_region import ExtractedTextRegion


class PDFExtractor(Protocol):
    """Read one-based pages or render them within the approved pixel budget.

    @author Johnpaul Chukwu
    @Date 2026-12-17
    """

    def page_count(self, source: BinaryIO) -> int:
        """Count pages before processing."""
        ...

    def regions(self, source: BinaryIO, page: int) -> Iterable[ExtractedTextRegion]:
        """Read embedded text and coordinates."""
        ...

    def render(
        self, source: BinaryIO, page: int, max_pixels: int
    ) -> AbstractContextManager[BinaryIO]:
        """Rasterize a page within the pixel limit."""
        ...

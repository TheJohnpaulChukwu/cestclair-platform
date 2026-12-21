"""Optional rasterization boundary for scanned and mixed sources."""

from contextlib import AbstractContextManager
from typing import BinaryIO, Protocol

from intelligence.extraction.domain.decode_budget import DecodeBudget
from intelligence.extraction.domain.digital_pdf_page import DigitalPDFPage

type RenderedCrop = tuple[BinaryIO, tuple[int, int, int, int]]


class PDFRenderer(Protocol):
    """Keep the pixel budget with the renderer.

    @author Johnpaul Chukwu
    @Date 2026-12-20
    """

    def render(
        self, snapshot: bytes, page: DigitalPDFPage, budget: DecodeBudget
    ) -> AbstractContextManager[RenderedCrop]:
        """Yield a PNG and its actual top-left page box after pixel rounding."""
        ...

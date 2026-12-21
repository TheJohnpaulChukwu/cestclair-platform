"""Optional rasterization boundary for scanned and mixed sources."""

from contextlib import AbstractContextManager
from typing import BinaryIO, Protocol


class PDFRenderer(Protocol):
    """Keep the pixel budget with the renderer.

    @author Johnpaul Chukwu
    @Date 2026-12-20
    """

    def render(
        self, source: BinaryIO, page: int, max_pixels: int
    ) -> AbstractContextManager[BinaryIO]:
        """Rasterize a page within the pixel limit."""
        ...

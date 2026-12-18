"""Ocr engine contract."""

from collections.abc import Iterable
from typing import BinaryIO, Protocol

from intelligence.extraction.domain.extracted_text_region import ExtractedTextRegion


class OCREngine(Protocol):
    """Recognize a bounded raster, retaining uncertain readings.

    @author Johnpaul Chukwu
    @Date 2026-12-17
    """

    def recognize(self, image: BinaryIO) -> Iterable[ExtractedTextRegion]:
        """Locate text in the supplied image."""
        ...

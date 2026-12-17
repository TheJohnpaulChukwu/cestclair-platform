"""Ocr engine contract."""

from collections.abc import Iterable
from typing import BinaryIO, Protocol

from intelligence.extraction.domain.region import Region


class OCR(Protocol):
    """Recognize a bounded raster, retaining uncertain readings.

    @author Johnpaul Chukwu
    @Date 2026-12-17
    """

    def recognize(self, image: BinaryIO) -> Iterable[Region]:
        """Locate text in the supplied image."""
        ...

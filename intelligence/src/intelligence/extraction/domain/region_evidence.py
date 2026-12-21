"""One observation and its supporting readings."""

from dataclasses import dataclass
from typing import Literal

from intelligence.extraction.domain.extracted_text_region import ExtractedTextRegion

type Box = tuple[int, int, int, int]


@dataclass(frozen=True)
class RegionEvidence:
    """Keep original alternatives even when a hidden text layer agrees.

    @author Johnpaul Chukwu
    @Date 2026-12-20
    """

    reading: ExtractedTextRegion
    source: Literal["embedded", "ocr"]
    alternatives: tuple[ExtractedTextRegion, ...] = ()

    @property
    def conflict(self) -> bool:
        """Allow differences in word segmentation without changing signs or digits."""
        if not self.alternatives:
            return False
        embedded = "".join(word.text for word in self.alternatives)
        return "".join(embedded.split()) != "".join(self.reading.text.split())

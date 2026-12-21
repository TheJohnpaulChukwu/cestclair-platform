"""Page-level review signals alongside the original digital layout."""

from dataclasses import dataclass

from intelligence.extraction.domain.digital_pdf_page import DigitalPDFPage
from intelligence.extraction.domain.extracted_text_region import ExtractedTextRegion
from intelligence.extraction.domain.region_evidence import Box, RegionEvidence


@dataclass(frozen=True)
class PageEvidence:
    """Separate unconfirmed hidden words from visible observations.

    @author Johnpaul Chukwu
    @Date 2026-12-20
    """

    original: DigitalPDFPage
    regions: tuple[RegionEvidence, ...]
    unverified_words: tuple[ExtractedTextRegion, ...]
    unreadable_boxes: tuple[Box, ...]

    @property
    def margins(self) -> str:
        """Only uncontested readings contribute to printed page controls."""
        return " ".join(
            region.reading.text
            for region in self.regions
            if not region.conflict
            and (region.reading.box[3] <= 2000 or region.reading.box[1] >= 8000)
        )

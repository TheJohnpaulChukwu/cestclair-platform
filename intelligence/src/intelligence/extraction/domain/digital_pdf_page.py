"""Original PDF page geometry and evidence."""

from dataclasses import dataclass

from intelligence.extraction.domain.extracted_text_region import ExtractedTextRegion


@dataclass(frozen=True)
class DigitalPDFPage:
    """Keep physical page identity and PDF points distinct from scaled word boxes.

    @author Johnpaul Chukwu
    @Date 2026-12-20
    """

    number: int
    width: float
    height: float
    rotation: int
    words: tuple[ExtractedTextRegion, ...]
    requires_ocr: bool
    unpositioned_text: tuple[str, ...]
    table_cells: tuple[tuple[int, int, int, int], ...]

    @property
    def margins(self) -> str:
        """Look for printed controls only in the outer fifths of the page."""
        return " ".join(
            word.text
            for word in self.words
            if word.box[3] <= 2000 or word.box[1] >= 8000
        )

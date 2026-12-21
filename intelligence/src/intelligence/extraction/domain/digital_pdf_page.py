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
    image_boxes: tuple[tuple[int, int, int, int], ...]
    unpositioned_text: tuple[str, ...]
    table_cells: tuple[tuple[int, int, int, int], ...]

    @property
    def requires_ocr(self) -> bool:
        """Preserve digital-only pages without rasterizing them."""
        return not self.words or bool(self.image_boxes)

    @property
    def raster_box(self) -> tuple[int, int, int, int]:
        """Use one enclosing crop per page to avoid rendering tiled scans twice."""
        if not self.image_boxes:
            return (0, 0, 10000, 10000)
        return (
            min(box[0] for box in self.image_boxes),
            min(box[1] for box in self.image_boxes),
            max(box[2] for box in self.image_boxes),
            max(box[3] for box in self.image_boxes),
        )

    @property
    def margins(self) -> str:
        """Look for printed controls only in the outer fifths of the page."""
        return " ".join(
            word.text
            for word in self.words
            if word.box[3] <= 2000 or word.box[1] >= 8000
        )

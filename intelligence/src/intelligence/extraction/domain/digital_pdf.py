"""Document-level digital evidence."""

from dataclasses import dataclass

from intelligence.extraction.domain.digital_pdf_page import DigitalPDFPage
from intelligence.extraction.domain.pdf_pagination import PDFPagination


@dataclass(frozen=True)
class DigitalPDF:
    """Keep page controls independent of whether every page has embedded text.

    @author Johnpaul Chukwu
    @Date 2026-12-20
    """

    pages: tuple[DigitalPDFPage, ...]

    @property
    def pagination(self) -> PDFPagination:
        """Compare printed controls in physical order."""
        return PDFPagination.from_labels([page.margins for page in self.pages])

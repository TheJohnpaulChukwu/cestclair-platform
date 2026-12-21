"""Completed page set for one extraction attempt."""

from dataclasses import dataclass

from intelligence.extraction.domain.page_evidence import PageEvidence
from intelligence.extraction.domain.pdf_pagination import PDFPagination


@dataclass(frozen=True)
class PDFEvidence:
    """Keep physical order even when printed numbering skips a page.

    @author Johnpaul Chukwu
    @Date 2026-12-20
    """

    pages: tuple[PageEvidence, ...]

    @property
    def pagination(self) -> PDFPagination:
        """Compare printed controls across both sources."""
        return PDFPagination.from_labels([page.margins for page in self.pages])

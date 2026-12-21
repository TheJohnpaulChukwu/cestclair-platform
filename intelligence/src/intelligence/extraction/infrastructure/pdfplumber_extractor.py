"""Read embedded PDF words inside the isolated synthetic decoder."""

import math
from io import SEEK_END, BytesIO
from typing import BinaryIO

import pdfplumber
from pdfminer.pdfdocument import PDFPasswordIncorrect
from pdfplumber.page import Page
from pdfplumber.utils.exceptions import MalformedPDFException, PdfminerException

from intelligence.config.app_config import APP_CONFIG
from intelligence.extraction.domain.digital_pdf import DigitalPDF
from intelligence.extraction.domain.digital_pdf_page import DigitalPDFPage
from intelligence.extraction.domain.extracted_text_region import ExtractedTextRegion


class PdfplumberExtractor:
    """Read from a bounded snapshot without opening paths or invoking repair.

    @author Johnpaul Chukwu
    @Date 2026-12-20
    """

    def extract(self, source: BinaryIO) -> DigitalPDF:
        """Return all pages together or refuse the document."""
        # A short read can end at a valid trailer from an earlier PDF revision.
        size = source.seek(0, SEEK_END)
        if size > APP_CONFIG.source_bytes:
            raise ValueError("limit")
        source.seek(0)
        data = source.read(size + 1)
        if len(data) != size:
            raise ValueError("unreadable")
        if not data.startswith(b"%PDF-") or not data.rstrip().endswith(b"%%EOF"):
            raise ValueError("unreadable")
        try:
            with BytesIO(data) as stream, pdfplumber.open(stream) as document:
                if document.doc.encryption is not None:
                    raise ValueError("encrypted")
                if document.doc.catalog.keys() & {
                    "AA",
                    "OpenAction",
                    "AcroForm",
                    "Names",
                }:
                    raise ValueError("unsupported")
                if not 1 <= len(document.pages) <= APP_CONFIG.decode_pages:
                    raise ValueError("limit")
                pages = []
                remaining = APP_CONFIG.pdf_word_limit
                cells_left = APP_CONFIG.pdf_cell_limit
                for page in document.pages:
                    evidence = _extract_page(page, remaining, cells_left)
                    cells_left -= len(evidence.table_cells)
                    remaining -= len(evidence.words) + len(evidence.unpositioned_text)
                    pages.append(evidence)
                    page.close()
                return DigitalPDF(tuple(pages))
        except (PdfminerException, MalformedPDFException) as error:
            if isinstance(error.__context__, PDFPasswordIncorrect):
                raise ValueError("encrypted") from None
            raise ValueError("unreadable") from None

    def page_count(self, source: BinaryIO) -> int:
        """Count physical pages only after document validation."""
        return len(self.extract(source).pages)

    def regions(self, source: BinaryIO, page: int) -> tuple[ExtractedTextRegion, ...]:
        """Support one-based lookups. Prefer extract for multi-page work."""
        pages = self.extract(source).pages
        if type(page) is not int or not 1 <= page <= len(pages):
            raise ValueError("invalid page")
        return pages[page - 1].words


def _box(
    page: Page, x0: float, top: float, x1: float, bottom: float
) -> tuple[int, int, int, int]:
    """Apply the same normalized, displayed coordinate space to cells and words."""
    left = round((x0 - page.bbox[0]) * 10000 / page.width)
    right = round((x1 - page.bbox[0]) * 10000 / page.width)
    start = round((top - page.bbox[1]) * 10000 / page.height)
    end = round((bottom - page.bbox[1]) * 10000 / page.height)
    if not (0 <= left < right <= 10000 and 0 <= start < end <= 10000):
        raise ValueError("unreadable")
    return left, start, right, end


def _extract_page(page: Page, remaining: int, cells_left: int) -> DigitalPDFPage:
    width, height = float(page.width), float(page.height)
    if not all(math.isfinite(side) and side > 0 for side in (width, height)):
        raise ValueError("unreadable")
    if page.rotation not in (0, 90, 180, 270) or page.page_obj.attrs.keys() & {
        "AA",
        "Annots",
    }:
        raise ValueError("unsupported")
    words = page.extract_words()
    if len(words) > remaining:
        raise ValueError("limit")
    regions = []
    unpositioned: list[str] = []
    for word in words:
        text = word["text"]
        if len(text.encode("utf-16-le")) > 1024:
            raise ValueError("limit")
        if (word["width"] == 0 or word["height"] == 0) and text.startswith("(cid:"):
            unpositioned.append(text)
            continue
        box = _box(page, word["x0"], word["top"], word["x1"], word["bottom"])
        regions.append(ExtractedTextRegion(text, box, None))

    # Bound candidate intersections before asking the table finder to pair edges.
    if len(page.edges) > APP_CONFIG.pdf_table_edge_limit:
        raise ValueError("limit")
    cells: list[tuple[int, int, int, int]] = []
    for table in page.find_tables():
        if len(cells) + len(table.cells) > cells_left:
            raise ValueError("limit")
        cells.extend(_box(page, *cell) for cell in table.cells)
    return DigitalPDFPage(
        page.page_number,
        width,
        height,
        page.rotation,
        tuple(regions),
        tuple(
            _box(page, image["x0"], image["top"], image["x1"], image["bottom"])
            for image in page.images
        ),
        tuple(unpositioned),
        tuple(cells),
    )

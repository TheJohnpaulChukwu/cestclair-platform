"""Exercise the PDF adapter with frozen, invented documents and no OCR."""

from io import BytesIO

import pytest

from intelligence.extraction.infrastructure.pdfplumber_extractor import (
    PdfplumberExtractor,
)
from intelligence.extraction.ports.pdf_extractor import PDFExtractor
from tests.corpus.oracle import ROOT

EXTRACTOR: PDFExtractor = PdfplumberExtractor()


def source(name: str) -> BytesIO:
    """Use the synthetic corpus only."""
    return BytesIO((ROOT / "v1" / name).read_bytes())


def test_positioned_statement() -> None:
    """Keep headers, dates, amounts, balances and duplicate charges in place."""
    stream = source("chequing.pdf")
    result = EXTRACTOR.extract(stream)
    if stream.closed or not result.pagination.complete:
        pytest.fail("lost caller stream or printed numbering")
    if result.pagination.numbers != (1, 2, 3):
        pytest.fail("incorrect printed order")
    for index, page in enumerate(result.pages, 1):
        if (page.number, page.width, page.height, page.rotation) != (
            index,
            612,
            340,
            0,
        ):
            pytest.fail("lost page geometry")
        if page.requires_ocr:
            pytest.fail("digital page sent to OCR")
        words = [region.text for region in page.words]
        for word in ("November", "2026", "Withdrawals", "Deposits", "Balance", "Page"):
            if word not in words:
                pytest.fail("lost control")
        for region in page.words:
            left, top, right, bottom = region.box
            if not (0 <= left < right <= 10000 and 0 <= top < bottom <= 10000):
                pytest.fail("word outside page")
    first = result.pages[0].words
    debits = [word.box for word in first if word.text == "-12.50"]
    if len(debits) != 2 or debits[0][3] >= debits[1][1]:
        pytest.fail("equal charges merged")
    for balance in first:
        if balance.text in ("987.50", "975.00") and balance.box[0] <= debits[0][2]:
            pytest.fail("balance moved to debit column")
    if sum(word.text == "1062.50" for word in result.pages[-1].words) != 2:
        pytest.fail("closing control merged with running balance")


def test_missing_printed_page() -> None:
    """The second physical page is printed page three."""
    document = EXTRACTOR.extract(source("missing.pdf"))
    if document.pagination.numbers != (1, 3) or document.pagination.gaps != (2,):
        pytest.fail("offsetting omissions concealed a missing page")


@pytest.mark.parametrize("name", ["scan.pdf", "mixed.pdf"])
def test_image_pages_need_review(name: str) -> None:
    """A readable header alone must not imply a complete page."""
    document = EXTRACTOR.extract(source(name))
    if not all(page.requires_ocr for page in document.pages):
        pytest.fail("missed image evidence")


@pytest.mark.parametrize(
    ("name", "code"), [("encrypted.pdf", "encrypted"), ("malformed.pdf", "unreadable")]
)
def test_refusal(name: str, code: str) -> None:
    """Refuse protected or broken files without returning partial text."""
    with pytest.raises(ValueError, match=f"^{code}$"):
        EXTRACTOR.extract(source(name))


def test_reject_unsafe_sources() -> None:
    """Reject oversized input and active catalogs before reading any words."""
    data = source("chequing.pdf").getvalue()
    active = data.replace(b"/PageMode", b"/AA      ", 1)
    with pytest.raises(ValueError, match="unsupported"):
        EXTRACTOR.extract(BytesIO(active))
    with pytest.raises(ValueError, match="limit"):
        EXTRACTOR.extract(BytesIO(data + bytes(12 * 1024 * 1024)))


def test_zero_width_glyph_is_retained_separately() -> None:
    """Do not invent a box or silently drop an undecodable separator."""
    page = EXTRACTOR.extract(source("chequing.pdf")).pages[0]
    if page.unpositioned_text != ("(cid:127)",):
        pytest.fail("unplaced glyph lost")


def test_single_page_api() -> None:
    """Lookups are one-based and repeatable on the same seekable input."""
    stream = source("missing.pdf")
    if EXTRACTOR.page_count(stream) != 2:
        pytest.fail("physical count confused with printed total")
    if tuple(EXTRACTOR.regions(stream, 2)) != EXTRACTOR.extract(stream).pages[1].words:
        pytest.fail("page lookup mismatch")
    for index in (0, 3, True):
        with pytest.raises(ValueError, match="invalid page"):
            EXTRACTOR.regions(stream, index)


def test_rotated_page() -> None:
    """Use displayed dimensions, including for degenerate vertical glyphs."""
    data = source("chequing.pdf").getvalue()
    rotated = data.replace(b"/Rotate 0 /Trans", b"/Rotate 90/Trans")
    first = EXTRACTOR.extract(BytesIO(rotated)).pages[0]
    if (first.rotation, first.width, first.height) != (90, 340, 612):
        pytest.fail("rotation lost")
    if "-12.50" not in {word.text for word in first.words}:
        pytest.fail("rotated charge lost")


def test_table_cell_geometry() -> None:
    """A ruled table supplies independent cells even without printed page labels."""
    from pathlib import Path

    path = Path(__file__).parent / "fixtures" / "ruled.pdf"
    result = EXTRACTOR.extract(BytesIO(path.read_bytes()))
    if result.pagination.complete:
        pytest.fail("missing control was treated as complete")
    page = result.pages[0]
    if len(page.table_cells) != 4 or (5000, 6000, 9000, 8000) not in page.table_cells:
        pytest.fail("lost debit cell")


def test_no_partial_document_on_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    """A second page must not get a fresh word allowance."""
    from intelligence.config.app_config import AppConfig

    monkeypatch.setattr(
        "intelligence.extraction.infrastructure.pdfplumber_extractor.APP_CONFIG",
        AppConfig(pdf_word_limit=50),
    )
    with pytest.raises(ValueError, match="limit"):
        EXTRACTOR.extract(source("chequing.pdf"))


@pytest.mark.parametrize(
    "limits",
    [{"decode_pages": 2}, {"pdf_table_edge_limit": 1}, {"pdf_cell_limit": 3}],
)
def test_configured_limits(
    limits: dict[str, int], monkeypatch: pytest.MonkeyPatch
) -> None:
    """Apply limits to physical pages, table discovery and total cells."""
    from dataclasses import replace
    from pathlib import Path

    from intelligence.config.app_config import APP_CONFIG

    monkeypatch.setattr(
        "intelligence.extraction.infrastructure.pdfplumber_extractor.APP_CONFIG",
        replace(APP_CONFIG, **limits),
    )
    fixture = Path(__file__).parent / "fixtures" / "ruled.pdf"
    stream = (
        source("chequing.pdf")
        if "decode_pages" in limits
        else BytesIO(fixture.read_bytes())
    )
    with pytest.raises(ValueError, match="limit"):
        EXTRACTOR.extract(stream)


def test_truncated_document() -> None:
    """A missing end marker must not yield partial evidence."""
    with pytest.raises(ValueError, match="unreadable"):
        EXTRACTOR.extract(BytesIO(source("chequing.pdf").getvalue()[:-10]))


def test_valid_prefix_is_not_a_complete_source() -> None:
    """A short read can itself end in a valid PDF trailer."""
    from unittest.mock import Mock

    data = source("chequing.pdf").getvalue()
    stream = Mock(wraps=BytesIO(data + b"unread"))
    stream.read.return_value = data
    with pytest.raises(ValueError, match="unreadable"):
        EXTRACTOR.extract(stream)

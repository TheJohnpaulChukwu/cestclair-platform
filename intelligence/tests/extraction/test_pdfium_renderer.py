"""Real synthetic PDFium rendering, geometry, resource limits and cleanup."""

from dataclasses import replace
from io import BytesIO
from unittest.mock import patch

import pytest
from PIL import Image

from intelligence.extraction.domain.decode_budget import DecodeBudget
from intelligence.extraction.infrastructure.pdfium_renderer import PDFiumRenderer
from intelligence.extraction.infrastructure.pdfplumber_extractor import (
    PdfplumberExtractor,
)
from intelligence.extraction.ports.pdf_renderer import PDFRenderer
from tests.corpus.oracle import ROOT

RENDERER: PDFRenderer = PDFiumRenderer()


@pytest.mark.parametrize(
    ("name", "height", "top"),
    [("scan.pdf", 680, 0), ("mixed.pdf", 550, 1912)],
)
def test_render_visible_area(name: str, height: int, top: int) -> None:
    """The image in the mixed PDF begins below a 65-point digital header."""
    snapshot = (ROOT / "v1" / name).read_bytes()
    page = PdfplumberExtractor().extract(BytesIO(snapshot)).pages[0]
    with (
        RENDERER.render(snapshot, page, DecodeBudget(1)) as (stream, box),
        Image.open(stream) as image,
    ):
        if image.size != (1224, height) or box != (0, top, 10000, 10000):
            pytest.fail("wrong crop dimensions or origin")
        if image.convert("L").getextrema() == (255, 255):
            pytest.fail("rendered blank page")
    if not stream.closed:
        pytest.fail("image stream remained open")


def test_reserve_before_allocation() -> None:
    """A refused render must never reach native allocation."""
    snapshot = (ROOT / "v1" / "scan.pdf").read_bytes()
    page = PdfplumberExtractor().extract(BytesIO(snapshot)).pages[0]
    budget = DecodeBudget(2)
    budget.reserve(4000, 4000, 16000)
    with patch("pypdfium2.PdfPage.render") as render:
        with (
            pytest.raises(ValueError, match="raster limit"),
            RENDERER.render(snapshot, page, budget),
        ):
            pytest.fail("overspend accepted")
        render.assert_not_called()


def test_mismatched_geometry() -> None:
    """Never map OCR coordinates onto another page geometry."""
    snapshot = (ROOT / "v1" / "scan.pdf").read_bytes()
    page = PdfplumberExtractor().extract(BytesIO(snapshot)).pages[0]
    for bad in (
        replace(page, number=0),
        replace(page, width=10),
        replace(page, rotation=90),
    ):
        with pytest.raises(ValueError), RENDERER.render(snapshot, bad, DecodeBudget(1)):
            pytest.fail("invalid page accepted")

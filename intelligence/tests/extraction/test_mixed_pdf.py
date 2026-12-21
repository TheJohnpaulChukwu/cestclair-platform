"""Regional evidence and whole-document retry on synthetic statements."""

from contextlib import nullcontext
from dataclasses import replace
from io import BytesIO
from unittest.mock import Mock

import pytest

from intelligence.extraction.application.mixed_pdf_extractor import MixedPDFExtractor
from intelligence.extraction.domain.digital_pdf import DigitalPDF
from intelligence.extraction.domain.extracted_text_region import (
    ExtractedTextRegion as Region,
)
from intelligence.extraction.infrastructure.pdfium_renderer import PDFiumRenderer
from intelligence.extraction.infrastructure.pdfplumber_extractor import (
    PdfplumberExtractor,
)
from tests.corpus.oracle import ROOT

MIXED = (ROOT / "v1/mixed.pdf").read_bytes()
PAGE = PdfplumberExtractor().extract(BytesIO(MIXED)).pages[0]
AMOUNT = Region("-12.50", (5000, 2000, 6000, 2400), 9800)


def test_mixed_header_and_body() -> None:
    """Keep the digital header and place each repeated amount on its own row."""
    repeated = AMOUNT._replace(box=(5000, 3000, 6000, 3400))
    ocr = Mock()
    ocr.recognize.return_value = [AMOUNT, repeated]
    result = MixedPDFExtractor(PdfplumberExtractor(), PDFiumRenderer(), ocr).extract(
        MIXED, Mock()
    )
    for page in result.pages:
        if (
            tuple(r.reading for r in page.regions if r.source == "embedded")
            != page.original.words
        ):
            pytest.fail("lost header")
        boxes = [r.reading.box for r in page.regions if r.source == "ocr"]
        if boxes != [(5000, 3530, 6000, 3853), (5000, 4338, 6000, 4662)]:
            pytest.fail(f"bad page coordinates {boxes}")


def test_digital_gap() -> None:
    """A missing printed page is independent of processing success."""
    renderer = Mock()
    result = MixedPDFExtractor(PdfplumberExtractor(), renderer, Mock()).extract(
        (ROOT / "v1/missing.pdf").read_bytes(), Mock()
    )
    renderer.render.assert_not_called()
    if result.pagination.gaps != (2,):
        pytest.fail("missing page hidden")


@pytest.mark.parametrize("sign", ["-", "+"])
def test_overlay(sign: str) -> None:
    """A split hidden layer can agree or disagree with one visible amount."""
    words = (
        Region(sign, (5000, 2000, 5200, 2400), None),
        Region("12.50", (5200, 2000, 6000, 2400), None),
    )
    pdf, renderer, ocr = Mock(), Mock(), Mock()
    pdf.extract.return_value = DigitalPDF((replace(PAGE, words=words * 2),))
    renderer.render.return_value = nullcontext((BytesIO(), (0, 0, 10000, 10000)))
    ocr.recognize.return_value = [AMOUNT, AMOUNT]
    page = MixedPDFExtractor(pdf, renderer, ocr).extract(MIXED, Mock()).pages[0]
    (region,) = page.regions
    if (
        region.reading != AMOUNT
        or region.alternatives != words
        or region.conflict != (sign == "+")
    ):
        pytest.fail("lost conflicting evidence or repeated a visible line")


def test_unreadable_scan() -> None:
    """An empty response must not confirm an unverified hidden layer."""
    pdf, ocr = Mock(), Mock()
    pdf.extract.return_value = DigitalPDF((replace(PAGE, words=(AMOUNT,)),))
    ocr.recognize.return_value = []
    page = MixedPDFExtractor(pdf, PDFiumRenderer(), ocr).extract(MIXED, Mock()).pages[0]
    if (
        page.regions
        or page.unverified_words != (AMOUNT,)
        or page.unreadable_boxes != PAGE.image_boxes
    ):
        pytest.fail("unreadable scan passed silently")


@pytest.mark.parametrize(
    "invalid",
    [
        AMOUNT._replace(text="😀" * 257),
        AMOUNT._replace(box=(0, 0, 0, 100)),
        AMOUNT._replace(confidence_bps=10001),
    ],
)
def test_invalid_ocr(invalid: Region) -> None:
    """Reject malformed evidence before reporting page completion."""
    ocr, progress = Mock(), Mock()
    ocr.recognize.return_value = [invalid]
    with pytest.raises(ValueError, match="OCR"):
        MixedPDFExtractor(PdfplumberExtractor(), PDFiumRenderer(), ocr).extract(
            MIXED, progress
        )
    progress.assert_not_called()


def test_interrupt_and_retry() -> None:
    """Page counts are the only effect until the whole document returns."""
    pdf, renderer, ocr = Mock(), Mock(), Mock()
    pages = tuple(replace(PAGE, number=n, words=()) for n in range(1, 21))
    pdf.extract.side_effect = [
        DigitalPDF(pages[:1]),
        DigitalPDF(pages),
        DigitalPDF(pages),
    ]
    renderer.render.return_value = nullcontext((BytesIO(), (0, 0, 10000, 10000)))
    ocr.recognize.side_effect = [[AMOUNT]] * 19 + [InterruptedError()] + [[AMOUNT]] * 20
    extractor = MixedPDFExtractor(pdf, renderer, ocr)
    completed = [extractor.extract(MIXED, Mock())]
    progress = Mock()
    with pytest.raises(InterruptedError):
        completed.append(extractor.extract(MIXED, progress))
    if len(completed) != 1 or progress.call_count != 18:
        pytest.fail("partial publication")
    completed.append(extractor.extract(MIXED, progress))
    if [len(doc.pages) for doc in completed] != [1, 20] or any(
        len(page.regions) != 1 for doc in completed for page in doc.pages
    ):
        pytest.fail("duplicate observations or lost document")
    if [call.args for call in progress.call_args_list] != [
        (i, 20) for i in [*range(1, 19), *range(1, 21)]
    ]:
        pytest.fail("wrong retry progress")


def test_separate_images_and_blank_reading() -> None:
    """Ignore OCR in the digital gap and report an unreadable second image."""
    left = (0, 0, 4000, 10000)
    right = (7000, 0, 10000, 10000)
    pdf, renderer, ocr = Mock(), Mock(), Mock()
    pdf.extract.return_value = DigitalPDF(
        (replace(PAGE, words=(AMOUNT,), image_boxes=(left, right)),)
    )
    renderer.render.return_value = nullcontext((BytesIO(), (0, 0, 10000, 10000)))
    ocr.recognize.return_value = [
        Region("left", left, 8500),
        AMOUNT,
        Region("", right, None),
    ]
    page = MixedPDFExtractor(pdf, renderer, ocr).extract(MIXED, Mock()).pages[0]
    if [region.source for region in page.regions] != [
        "ocr",
        "embedded",
    ] or page.unreadable_boxes != (right,):
        pytest.fail("lost gap or duplicated unreadable area")


def test_bound_comparison_work() -> None:
    """Reject excessive word-to-line comparisons before entering nested loops."""
    pdf, renderer, ocr = Mock(), Mock(), Mock()
    pdf.extract.return_value = DigitalPDF((replace(PAGE, words=(AMOUNT,) * 2000),))
    renderer.render.return_value = nullcontext((BytesIO(), (0, 0, 10000, 10000)))
    ocr.recognize.return_value = [AMOUNT] * 2000
    with pytest.raises(ValueError, match="comparison limit"):
        MixedPDFExtractor(pdf, renderer, ocr).extract(MIXED, Mock())


def test_shared_evidence_budget() -> None:
    """Stop consuming the OCR iterator as soon as the document limit is exceeded."""
    from intelligence.config.app_config import APP_CONFIG

    pdf, renderer, ocr = Mock(), Mock(), Mock()
    pdf.extract.return_value = DigitalPDF(
        (replace(PAGE, words=(AMOUNT,) * APP_CONFIG.pdf_word_limit),)
    )
    renderer.render.return_value = nullcontext((BytesIO(), (0, 0, 10000, 10000)))
    ocr.recognize.return_value = [AMOUNT]
    with pytest.raises(ValueError, match="evidence limit"):
        MixedPDFExtractor(pdf, renderer, ocr).extract(MIXED, Mock())

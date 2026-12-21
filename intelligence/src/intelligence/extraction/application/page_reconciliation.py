"""Compare visible lines and embedded words in displayed page coordinates."""

from heapq import merge

from intelligence.config.app_config import APP_CONFIG
from intelligence.extraction.domain.digital_pdf_page import DigitalPDFPage
from intelligence.extraction.domain.extracted_text_region import ExtractedTextRegion
from intelligence.extraction.domain.page_evidence import PageEvidence
from intelligence.extraction.domain.region_evidence import Box, RegionEvidence


def page_reading(line: ExtractedTextRegion, crop: Box) -> ExtractedTextRegion:
    """Reject invalid readings before mapping crop coordinates to the page."""
    left, top, right, bottom = line.box
    score = line.confidence_bps
    if (
        any(type(n) is not int for n in line.box)
        or not 0 <= left < right <= 10000
        or not 0 <= top < bottom <= 10000
        or len(line.text.encode("utf-16-le")) > 1024
        or (score is not None and (type(score) is not int or not 0 <= score <= 10000))
    ):
        raise ValueError("invalid OCR reading")
    x, y, r, b = crop
    box = (
        x + round(left * (r - x) / 10000),
        y + round(top * (b - y) / 10000),
        x + round(right * (r - x) / 10000),
        y + round(bottom * (b - y) / 10000),
    )
    if box[0] >= box[2] or box[1] >= box[3]:
        raise ValueError("collapsed OCR box")
    return line._replace(box=box)


def _contains_center(area: Box, word: Box) -> bool:
    left, top, right, bottom = area
    return (
        2 * left <= word[0] + word[2] < 2 * right
        and 2 * top <= word[1] + word[3] < 2 * bottom
    )


def reconcile_page(
    page: DigitalPDFPage, readings: list[ExtractedTextRegion]
) -> PageEvidence:
    """Assign each hidden word once, preserving identical amounts at other positions."""
    areas = page.image_boxes or ((page.raster_box,) if page.requires_ocr else ())
    # Bound worst-case image membership and word matching before the first scan.
    comparisons = len(areas) * (2 * len(readings) + len(page.words)) + len(
        page.words
    ) * len(readings)
    if comparisons > APP_CONFIG.pdf_page_comparison_limit:
        raise ValueError("page comparison limit")
    lines: dict[ExtractedTextRegion, list[ExtractedTextRegion]] = {}
    unreadable = []
    for line in readings:
        if not line.text.strip():
            unreadable.append(line.box)
        elif any(_contains_center(area, line.box) for area in areas):
            lines.setdefault(line, [])
    for area in areas:
        if not any(_contains_center(area, line.box) for line in lines):
            unreadable.append(area)
    regions = []
    unverified = []
    for word in dict.fromkeys(page.words):
        if not any(_contains_center(area, word.box) for area in areas):
            regions.append(RegionEvidence(word, "embedded"))
            continue
        for line, words in lines.items():
            if _contains_center(line.box, word.box):
                words.append(word)
                break
        else:
            unverified.append(word)
    visible = []
    for line, words in lines.items():
        words.sort(key=lambda word: word.box[0])
        visible.append(RegionEvidence(line, "ocr", tuple(words)))
    # A currency label can sit slightly higher than its neighbours on the same line.
    # Interleave OCR without re-sorting the parser's embedded reading order.
    visible.sort(key=_position)
    ordered = tuple(merge(regions, visible, key=_position))
    return PageEvidence(
        page, ordered, tuple(unverified), tuple(dict.fromkeys(unreadable))
    )


def _position(region: RegionEvidence) -> tuple[int, int]:
    left, top, _, _ = region.reading.box
    return top, left

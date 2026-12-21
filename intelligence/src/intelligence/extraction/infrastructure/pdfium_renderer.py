"""Bounded PDFium rasterization of the already validated document snapshot."""

from collections.abc import Iterator
from contextlib import closing, contextmanager
from io import BytesIO
from math import ceil, isclose

import pypdfium2 as pdfium
from intelligence.config.app_config import APP_CONFIG
from intelligence.extraction.domain.decode_budget import DecodeBudget
from intelligence.extraction.domain.digital_pdf_page import DigitalPDFPage
from intelligence.extraction.ports.pdf_renderer import RenderedCrop


class PDFiumRenderer:
    """Release native resources before handing the bounded PNG to OCR.

    @author Johnpaul Chukwu
    @Date 2026-12-20
    """

    @contextmanager
    def render(
        self, snapshot: bytes, page: DigitalPDFPage, budget: DecodeBudget
    ) -> Iterator[RenderedCrop]:
        """Refuse inconsistent geometry before any bitmap allocation."""
        if not page.requires_ocr or not 0 < len(snapshot) <= APP_CONFIG.source_bytes:
            raise ValueError("invalid raster source")
        with BytesIO() as stream:
            try:
                with closing(pdfium.PdfDocument(snapshot)) as document:
                    if not 1 <= page.number <= len(document) <= APP_CONFIG.decode_pages:
                        raise ValueError("invalid page")
                    with closing(document[page.number - 1]) as native:
                        box = _render_crop(native, page, budget, stream)
            except pdfium.PdfiumError:
                raise ValueError("unreadable") from None
            stream.seek(0)
            yield stream, box


def _render_crop(
    native: pdfium.PdfPage, page: DigitalPDFPage, budget: DecodeBudget, stream: BytesIO
) -> tuple[int, int, int, int]:
    width, height = native.get_size()
    if (
        not isclose(width, page.width, abs_tol=0.001)
        or not isclose(height, page.height, abs_tol=0.001)
        or native.get_rotation() != page.rotation
    ):
        raise ValueError("page geometry mismatch")
    scale = APP_CONFIG.pdf_render_scale
    w, h = ceil(width * scale), ceil(height * scale)
    left, top, right, bottom = page.raster_box
    if not (0 <= left < right <= 10000 and 0 <= top < bottom <= 10000):
        raise ValueError("invalid crop")
    x0, y0 = round(left * w / 10000), round(top * h / 10000)
    x1, y1 = round(right * w / 10000), round(bottom * h / 10000)
    budget.reserve(x1 - x0, y1 - y0, (x1 - x0) * 4)
    # PDFium takes margins in points, starting at the bottom left.
    margins = (x0 / scale, (h - y1) / scale, (w - x1) / scale, y0 / scale)
    with closing(
        native.render(
            scale=scale,
            crop=margins,
            force_bitmap_format=pdfium.raw.FPDFBitmap_BGRA,
            rev_byteorder=True,
        )
    ) as bitmap:
        if (bitmap.width, bitmap.height, bitmap.stride) != (
            x1 - x0,
            y1 - y0,
            (x1 - x0) * 4,
        ):
            raise ValueError("bitmap geometry mismatch")
        with bitmap.to_pil() as pixels:
            pixels.save(stream, format="PNG")
    return (
        round(x0 * 10000 / w),
        round(y0 * 10000 / h),
        round(x1 * 10000 / w),
        round(y1 * 10000 / h),
    )

"""Provisional raster limits for synthetic decoder trials."""

from intelligence.config.app_config import APP_CONFIG


class DecodeBudget:
    """Charge each page before allocating its four-channel raster.

    @author Johnpaul Chukwu
    @Date 2026-12-17
    """

    def __init__(self, pages: int) -> None:
        """Start a separate budget for every document."""
        if type(pages) is not int or not 1 <= pages <= APP_CONFIG.decode_pages:
            raise ValueError("invalid page count")
        self._pages = pages
        self._pixels = APP_CONFIG.decode_pixels

    def reserve(self, width: int, height: int, stride_bytes: int) -> None:
        """Count row padding toward peak bytes and pixels across the document."""
        if any(type(n) is not int or n <= 0 for n in (width, height, stride_bytes)):
            raise ValueError("invalid dimensions")
        pixels = width * height
        if (
            not self._pages
            or pixels > self._pixels
            or stride_bytes < 4 * width
            or stride_bytes * height > APP_CONFIG.render_bytes
        ):
            raise ValueError("raster limit exceeded")
        self._pages -= 1
        self._pixels -= pixels

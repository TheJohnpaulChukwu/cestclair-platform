"""Region contract."""

from typing import NamedTuple


class ExtractedTextRegion(NamedTuple):
    """Printed evidence in top-left page units, scaled to 10,000.

    @author Johnpaul Chukwu
    @Date 2026-12-17
    """

    text: str
    box: tuple[int, int, int, int]
    confidence_bps: int | None

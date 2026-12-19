"""Bounded second readings for the offline raster benchmark."""

from collections.abc import Callable, Sequence
from dataclasses import dataclass

import cv2
import numpy as np
from numpy.typing import NDArray

_MAX_RETRIES = 8
_MAX_CROP_PIXELS = 262_144
_MIN_CONTRAST = 64
_MIN_SIGNED_CONFIDENCE = 0.95

type Pixels = NDArray[np.uint8]
type Box = tuple[int, int, int, int]
type Reading = tuple[str, float | None]
type Line = tuple[Box, str, float | None]


@dataclass(frozen=True)
class RegionReview:
    """Keep both readings attached to the original raster position.

    @author Johnpaul Chukwu
    @Date 2026-12-19
    """

    index: int
    box: Box
    original: Reading
    transform: str
    retry: Reading | None
    outcome: str

    @property
    def conflict(self) -> bool:
        """Only compare text. Confidence cannot settle a disagreement."""
        return self.retry is not None and self.original[0] != self.retry[0]

    @property
    def unresolved(self) -> bool:
        """Keep failed, conflicting and still ambiguous readings open."""
        return (
            self.outcome != "read"
            or self.conflict
            or self.retry is None
            or _uncertain_sign(*self.retry)
        )


def review_regions(
    source: Pixels, lines: Sequence[Line], recognize: Callable[[Pixels], Reading]
) -> list[RegionReview]:
    """Review suspect regions after completing the original pass."""
    height, width = source.shape[:2]
    reviews = []
    attempts = 0
    for index, (box, text, confidence) in enumerate(lines):
        left, top, right, bottom = box
        if not (0 <= left < right <= width and 0 <= top < bottom <= height):
            raise ValueError("invalid raster box")
        crop = source[top:bottom, left:right]
        transform = _choose_transform(crop, text, confidence)
        if transform is None:
            continue

        retry = None
        if attempts >= _MAX_RETRIES:
            outcome = "budget_exhausted"
        elif (right - left) * (bottom - top) > _MAX_CROP_PIXELS:
            outcome = "crop_too_large"
        else:
            attempts += 1
            try:
                retry = recognize(_enhance(crop, transform))
            except (cv2.error, RuntimeError):
                outcome = "retry_failed"
            else:
                outcome = "read" if retry[0].strip() else "unreadable"
        reviews.append(
            RegionReview(index, box, (text, confidence), transform, retry, outcome)
        )
    return reviews


def _choose_transform(crop: Pixels, text: str, confidence: float | None) -> str | None:
    contrast = int(crop.max()) - int(crop.min())
    if contrast == 0:
        return None
    if contrast < _MIN_CONTRAST:
        return "stretch"
    return "bicubic_2x" if _uncertain_sign(text, confidence) else None


def _uncertain_sign(text: str, confidence: float | None) -> bool:
    token = text.strip()
    signs = {"+", "-", "\N{MINUS SIGN}"}
    return token in signs or (
        token[:1] in signs
        and any(char.isdecimal() for char in token)
        and (confidence is None or confidence < _MIN_SIGNED_CONFIDENCE)
    )


def _enhance(crop: Pixels, transform: str) -> Pixels:
    if transform == "stretch":
        enhanced = cv2.normalize(crop, None, 0, 255, cv2.NORM_MINMAX)
    else:
        enhanced = cv2.resize(crop, (0, 0), fx=2, fy=2, interpolation=cv2.INTER_CUBIC)
    return np.asarray(enhanced, dtype=np.uint8)

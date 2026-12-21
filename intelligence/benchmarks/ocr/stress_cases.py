"""Synthetic engineering stress rasters. No file inputs or private samples."""

import cv2
import numpy as np

AMOUNTS = (
    "-12.50",
    "+12.50",
    "-8,500.00",
    "+0.09",
    "-12.50",
    "-64.00",
    "+40.00",
    "-40.00",
)
_LABELS = (
    "MARKET",
    "REFUND",
    "RENT",
    "INTEREST",
    "MARKET",
    "PENDING",
    "POSTED",
    "FUEL",
)
FIRST_CENTER = 100
ROW_HEIGHT = 80
AMOUNT_LEFT = 360


def stress_images() -> dict[str, bytes]:
    """Produce paired light and dark controls with the same row geometry."""
    images = {}
    for theme, background, ink in (("light", 245, 15), ("dark", 15, 245)):
        for effect in ("clear", "blur", "faint", "jpeg", "sign", "prefix", "combined"):
            raster = np.full((720, 720), background, dtype=np.uint8)
            faint = background + (38 if ink > background else -38)
            for row, (label, amount) in enumerate(zip(_LABELS, AMOUNTS, strict=True)):
                baseline = FIRST_CENTER + ROW_HEIGHT * row + 10
                for x, text in ((36, label), (420, amount)):
                    color = faint if effect in ("faint", "combined") else ink
                    cv2.putText(
                        raster,
                        text,
                        (x, baseline),
                        cv2.FONT_HERSHEY_SIMPLEX,
                        1.15,
                        color,
                        2,
                        cv2.LINE_AA,
                    )
                if effect in ("sign", "prefix"):
                    # The first blank column after the sign differs by glyph.
                    end = 434 if amount.startswith("-") else 440
                    if effect == "prefix":
                        end = 450
                    patch = raster[baseline - 32 : baseline + 5, 420:end]
                    patch[:] = np.rint(
                        background + (patch.astype(np.float32) - background) * 0.12
                    )
            if effect in ("blur", "combined"):
                raster[:] = cv2.GaussianBlur(raster, (15, 15), 2.8)
            jpeg = effect in ("jpeg", "combined")
            ok, encoded = cv2.imencode(
                ".jpg" if jpeg else ".png",
                raster,
                [cv2.IMWRITE_JPEG_QUALITY, 8] if jpeg else [],
            )
            if not ok:
                raise ValueError("synthetic encoding failed")
            images[f"{theme}-{effect}"] = encoded.tobytes()
    return images

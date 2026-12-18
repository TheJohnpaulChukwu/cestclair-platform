"""Offline D40 engineering measurements. No model, intake or holdout access."""

import hashlib
import json
from collections import Counter
from math import ceil
from pathlib import Path

from intelligence.extraction.domain.extracted_text_region import ExtractedTextRegion

from .oracle import ROOT, TUNING

_IMAGES = ("statement.jpg", "phone.png", "poster.png")
_MANIFEST = "114c48f1a1d2f040221baaac7527182b2cc2da72df4fee4dddb465e12944ce21"


def _verified_bytes(path: Path) -> bytes:
    """Compare the exact input snapshot against the frozen manifest."""
    manifest = (ROOT / "hashes.json").read_bytes()
    if hashlib.sha256(manifest).hexdigest() != _MANIFEST:
        raise ValueError("manifest digest mismatch")
    hashes = json.loads(manifest)
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != hashes[path.name]:
        raise ValueError("fixture digest mismatch")
    return data


def frozen_images() -> dict[str, bytes]:
    """Supply both adapters with the same immutable snapshots."""
    images = {}
    for name in _IMAGES:
        if name not in TUNING:
            raise ValueError("not a tuning image")
        images[name] = _verified_bytes(ROOT / "v1" / name)
    return images


def amount_errors(name: str, readings: list[str]) -> tuple[int, int]:
    """Count missing and extra printed signed amounts, independent of row accuracy."""
    if name not in _IMAGES or name not in TUNING:
        raise ValueError("not a tuning image")
    rows = json.loads(_verified_bytes(ROOT / "answers.json"))[TUNING[name]]["rows"]
    if not isinstance(rows, list):
        raise ValueError("invalid reference rows")
    wanted = Counter(row[4] for row in rows)
    observed = Counter(readings)
    return (wanted - observed).total(), (observed - wanted).total()


def percentiles(samples: list[int]) -> tuple[int, int]:
    """Report nearest-rank p50 and p95 in the measured units."""
    if not samples:
        raise ValueError("no measurements")
    ordered = sorted(samples)
    return ordered[ceil(len(samples) * 0.5) - 1], ordered[ceil(len(samples) * 0.95) - 1]


def compare_readings(
    original: ExtractedTextRegion, retry: ExtractedTextRegion | None
) -> tuple[ExtractedTextRegion, ExtractedTextRegion | None, bool]:
    """Compare readings only after mapping a targeted retry to its source box."""
    if retry is not None and retry.box != original.box:
        raise ValueError("different source region")
    return original, retry, retry is not None and original.text != retry.text

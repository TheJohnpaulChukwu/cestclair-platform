"""Protect benchmark separation and prevent apparently correct aggregate scores."""

from unittest.mock import patch

import pytest

from .ocr_comparison import amount_errors, frozen_images, percentiles


def test_images_are_identical_across_runs() -> None:
    """Only allow frozen engineering rasters, never QA or PDF inputs."""
    inputs = frozen_images()
    if set(inputs) != {"phone.png", "statement.jpg", "poster.png"}:
        pytest.fail("wrong partition")
    if inputs != frozen_images():
        pytest.fail("inputs changed")


def test_reject_substitution_before_scoring() -> None:
    """Equal size cannot establish equality."""
    from pathlib import Path

    read = Path.read_bytes

    def altered(path: Path) -> bytes:
        original = read(path)
        return b"X" + original[1:] if path.name == "phone.png" else original

    with (
        patch.object(Path, "read_bytes", altered),
        pytest.raises(ValueError, match="digest"),
    ):
        frozen_images()


def test_count_equal_charges_and_signed_values() -> None:
    """An aggregate or unsigned score must not conceal these differences."""
    if amount_errors("phone.png", ["-64.00", "-12.50", "+12.50"]) != (1, 1):
        pytest.fail("wrong sign hidden")
    if amount_errors("phone.png", ["-64.00", "-12.50"]) != (1, 0):
        pytest.fail("equal purchase lost")
    if amount_errors("poster.png", ["+15.00"]) != (0, 1):
        pytest.fail("spurious amount ignored")
    with pytest.raises(ValueError):
        amount_errors("tablet.jpg", [])


def test_nearest_rank() -> None:
    """Use observed samples and refuse empty runs."""
    if percentiles(list(range(20, 0, -1))) != (10, 19):
        pytest.fail("unexpected rank")
    with pytest.raises(ValueError):
        percentiles([])


def test_conflicting_signs_stay_at_the_same_location() -> None:
    """The original is always retained, even if the second score is higher."""
    from intelligence.extraction.domain.extracted_text_region import ExtractedTextRegion

    from .ocr_comparison import compare_readings

    original = ExtractedTextRegion("-12.50", (10, 5, 90, 40), 6000)
    alternative = original._replace(text="+12.50", confidence_bps=9800)
    if compare_readings(original, alternative) != (original, alternative, True):
        pytest.fail("disagreement lost")
    if compare_readings(original, None) != (original, None, False):
        pytest.fail("unexpected retry")
    with pytest.raises(ValueError):
        compare_readings(original, alternative._replace(box=(5, 10, 40, 90)))


def test_reject_modified_answer_key() -> None:
    """Use the same frozen manifest for scoring and invocation."""
    from pathlib import Path

    read = Path.read_bytes

    def changed(path: Path) -> bytes:
        return b"{}" if path.name == "answers.json" else read(path)

    with (
        patch.object(Path, "read_bytes", changed),
        pytest.raises(ValueError, match="digest"),
    ):
        amount_errors("phone.png", [])

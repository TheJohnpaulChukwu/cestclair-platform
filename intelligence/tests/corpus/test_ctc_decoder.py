"""Check raw OCR readings before any financial interpretation."""

import pytest

from .ctc_decoder import decode_ctc


def test_blank_separates_repeated_digits() -> None:
    """Preserve significant zeros while collapsing duplicate timesteps."""
    if decode_ctc([1, 1, 2, 3, 0, 3], ["-", ".", "0"]) != "-.00":
        pytest.fail("lost a significant zero")


@pytest.mark.parametrize("index", [-1, 3])
def test_invalid_class(index: int) -> None:
    """Refuse out-of-range labels instead of returning partial text."""
    with pytest.raises(ValueError):
        decode_ctc([1, index], ["é", " "])

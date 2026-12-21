"""Printed page labels are independent of the PDF page count."""

import pytest

from intelligence.extraction.domain.pdf_pagination import PDFPagination


@pytest.mark.parametrize(
    ("labels", "gaps"),
    [
        (["Page 1 of 3", "Page 3 of 3"], (2,)),
        (["Page 1 of 2", "Page 2 of 2"], ()),
        (["Page 2 sur 3"], (1, 3)),
        (["Page 1 / 2"], (2,)),
    ],
)
def test_gaps(labels: list[str], gaps: tuple[int, ...]) -> None:
    """Do not infer continuity from matching balances or physical order."""
    result = PDFPagination.from_labels(labels)
    if result.gaps != gaps or result.complete != (not gaps):
        pytest.fail("incorrect printed sequence")


@pytest.mark.parametrize(
    "labels",
    [
        [],
        ["1"],
        ["Page 1 of 1", ""],
        ["Page 1 of 2", "Page 1 of 2"],
        ["Page 2 of 2", "Page 1 of 2"],
        ["Page 1 of 2", "Page 2 of 3"],
        ["Page 1 of 999999"],
        ["Page 0 of 1"],
        ["Page 2 of 1"],
        ["Page 1 of 1 Page 2 of 2"],
    ],
)
def test_unknown_or_conflicting_numbering(labels: list[str]) -> None:
    """Unreliable controls cannot establish completeness."""
    result = PDFPagination.from_labels(labels)
    if result.complete or result.gaps is not None:
        pytest.fail("unknown page count was trusted")

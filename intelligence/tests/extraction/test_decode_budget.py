"""Check per-document and per-render boundaries before allocation."""

import unittest

from intelligence.extraction.domain.decode_budget import DecodeBudget


class BudgetTests(unittest.TestCase):
    """Exercise synthetic limits independently of any OCR library.

    @author Johnpaul Chukwu
    @Date 2026-12-17
    """

    def test_page_count(self) -> None:
        """Each declared page can be charged once in order."""
        budget = DecodeBudget(500)
        for _ in range(500):
            budget.reserve(1, 1, 4)
        with self.assertRaises(ValueError):
            budget.reserve(1, 1, 4)
        for count in (0, 501, True):
            with self.assertRaises(ValueError):
                DecodeBudget(count)

    def test_dimensions(self) -> None:
        """Count all decoded pixels and check each padded row before rendering."""
        budget = DecodeBudget(2)
        budget.reserve(4000, 4000, 16000)
        with self.assertRaises(ValueError):
            budget.reserve(1, 1, 4)
        DecodeBudget(1).reserve(1, 1, 64_000_000)
        for shape in [
            (1, 1, 64_000_001),
            (0, 1, 4),
            (2, 1, 7),
            (1, 16_000_001, 4),
            (1, -1, 4),
            (True, 1, 4),
        ]:
            with self.assertRaises(ValueError):
                DecodeBudget(1).reserve(*shape)

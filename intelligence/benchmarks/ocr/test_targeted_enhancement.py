"""Protect original evidence during offline, crop-only OCR retries."""

import unittest
from unittest.mock import Mock

import numpy as np
from targeted_enhancement import review_regions

BOX = (2, 1, 6, 3)


class EnhancementTests(unittest.TestCase):
    """Exercise the retry policy without model weights or application I/O.

    @author Johnpaul Chukwu
    @Date 2026-12-19
    """

    def setUp(self) -> None:
        """Use uneven borders to expose incorrect page offsets."""
        self.source = np.zeros((5, 8, 3), dtype=np.uint8)
        self.source[1:3, 2:6:2] = 255
        self.read = Mock(return_value=("+8.00", 0.999))

    def test_clear_reading_skips_retry(self) -> None:
        """A clean amount or ordinary prose does not need a second pass."""
        lines = [(BOX, "-8.00", 0.95), (BOX, "POSTED", 0.5)]
        self.assertEqual(review_regions(self.source, lines, self.read), [])
        self.read.assert_not_called()

    def test_conflicting_sign(self) -> None:
        """A higher retry confidence must never erase an original minus."""
        lines = [(BOX, "-8.00", 0.7)]
        (review,) = review_regions(self.source, lines, self.read)
        self.assertEqual(review.box, BOX)
        self.assertEqual(review.original, ("-8.00", 0.7))
        self.assertEqual(review.retry, ("+8.00", 0.999))
        self.assertTrue(review.conflict)
        self.assertTrue(review.unresolved)
        self.assertEqual(self.read.call_args.args[0].shape, (4, 8, 3))
        self.read.assert_called_once()

    def test_faint_text(self) -> None:
        """Stretch the selected crop only and preserve repeated observations."""
        self.source[1:3, 2:6] = 120 + self.source[1:3, 2:6] // 32
        self.source.flags.writeable = False
        reviews = review_regions(self.source, [(BOX, "+8.00", 1.0)] * 2, self.read)
        self.assertEqual([review.index for review in reviews], [0, 1])
        self.assertFalse(reviews[0].conflict)
        self.assertFalse(reviews[0].unresolved)
        enhanced = self.read.call_args.args[0]
        self.assertEqual((enhanced.min(), enhanced.max()), (0, 255))
        self.assertEqual(enhanced.shape, (2, 4, 3))

    def test_unreadable_retry_and_cap(self) -> None:
        """An empty result or exhausted budget must remain visible."""
        self.read.return_value = ("", None)
        reviews = review_regions(
            self.source, [(BOX, "\N{MINUS SIGN}", None)] * 9, self.read
        )
        self.assertEqual(self.read.call_count, 8)
        self.assertTrue(reviews[0].conflict)
        self.assertIsNone(reviews[-1].retry)
        self.assertEqual(reviews[-1].outcome, "budget_exhausted")

    def test_rejects_invalid_coordinates(self) -> None:
        """Negative Python offsets must never address another source region."""
        for box in [(-1, 0, 1, 1), (1, 1, 1, 3), (1, 1, 9, 4)]:
            with self.assertRaises(ValueError):
                review_regions(self.source, [(box, "-", None)], self.read)
        self.read.assert_not_called()

    def test_retry_failure_keeps_original(self) -> None:
        """Keep the original and record a failed inference explicitly."""
        self.read.side_effect = RuntimeError("inference failed")
        (review,) = review_regions(self.source, [(BOX, "-", 0.9)], self.read)
        self.assertEqual(review.original, ("-", 0.9))
        self.assertIsNone(review.retry)
        self.assertEqual(review.outcome, "retry_failed")

    def test_oversized_and_flat_crops(self) -> None:
        """Bound enlargement and avoid creating evidence on a blank patch."""
        source = np.zeros((513, 513, 3), dtype=np.uint8)
        source[0, 0] = 255
        lines = [((0, 0, 513, 513), "-", 0.6), (BOX, "-", None)]
        (review,) = review_regions(source, lines, self.read)
        self.assertEqual(review.outcome, "crop_too_large")
        self.read.assert_not_called()

    def test_agreement_on_a_lone_sign_is_unresolved(self) -> None:
        """Confidence and agreement cannot supply a missing amount."""
        self.read.return_value = ("-", 1.0)
        (review,) = review_regions(self.source, [(BOX, "-", 0.5)], self.read)
        self.assertFalse(review.conflict)
        self.assertTrue(review.unresolved)

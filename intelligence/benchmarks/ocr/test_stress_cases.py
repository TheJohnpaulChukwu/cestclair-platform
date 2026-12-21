"""Guard the independent raster generation and positional scoring contract."""

import hashlib
import json
import unittest
from pathlib import Path

import cv2
import numpy as np
from stress_cases import AMOUNTS, stress_images
from stress_score import score_amounts


class StressTests(unittest.TestCase):
    """Ensure money errors and repeated observations cannot cancel out.

    @author Johnpaul Chukwu
    @Date 2026-12-19
    """

    def test_distinct_repeatable_images(self) -> None:
        """Both polarities must have every degradation and one clean control."""
        images = stress_images()
        self.assertEqual(images, stress_images())
        self.assertEqual(len(images), 14)
        self.assertEqual(len(set(images.values())), 14)

    def test_swapped_and_missing(self) -> None:
        """Compare the printed sign and decimal places in the correct row."""
        rows = [(100 + 80 * i, text, None) for i, text in enumerate(AMOUNTS)]
        self.assertEqual(score_amounts(rows).exact, len(rows))
        rows[0] = (100, AMOUNTS[1], None)
        rows[1] = (180, AMOUNTS[0], None)
        rows.pop()
        result = score_amounts(rows)
        self.assertEqual(result.exact, len(AMOUNTS) - 3)
        self.assertEqual(result.missing, 1)

    def test_alternative_is_not_a_correction(self) -> None:
        """Count helpful and harmful retries independently of original accuracy."""
        rows = [(100, AMOUNTS[0], "0"), (180, "0", AMOUNTS[1])]
        result = score_amounts(rows)
        self.assertEqual((result.exact, result.helpful, result.harmful), (1, 1, 1))

    def test_split_and_extra_tokens(self) -> None:
        """Do not silently join fragments or select a convenient duplicate."""
        result = score_amounts([(100, AMOUNTS[0], None)] * 2 + [(800, "0", None)])
        self.assertEqual((result.exact, result.extra, result.ambiguous), (0, 2, 1))

    def test_sign_fade_preserves_digits(self) -> None:
        """The prefix challenge can affect digits, the sign challenge cannot."""
        images = stress_images()
        for theme in ("dark", "light"):
            control, faded = [
                cv2.imdecode(np.frombuffer(images[f"{theme}-{effect}"], np.uint8), 0)
                for effect in ("clear", "sign")
            ]
            if control is None or faded is None:
                self.fail("failed to decode stress image")
            for row, amount in enumerate(AMOUNTS):
                band = slice(60 + 80 * row, 140 + 80 * row)
                start = 434 if amount.startswith("-") else 440
                np.testing.assert_array_equal(
                    control[band, start:], faded[band, start:]
                )
                self.assertFalse(np.array_equal(control[band], faded[band]))

    def test_frozen_manifest(self) -> None:
        """Require the pinned raster bytes and expected amounts on replay."""
        manifest = json.loads(
            Path(__file__).with_name("stress_manifest.json").read_text()
        )
        self.assertEqual(manifest["expected"], list(AMOUNTS))
        actual = {
            name: [len(image), hashlib.sha256(image).hexdigest()]
            for name, image in stress_images().items()
        }
        self.assertEqual(actual, manifest["images"])

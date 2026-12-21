"""Offline D40 tests with the pinned benchmark NumPy installation."""

import tracemalloc
import unittest

import numpy as np
from detector_tensor import detector_tensor


class DetectorTensorTests(unittest.TestCase):
    """Protect detector inputs and limit temporary allocations.

    @author Johnpaul Chukwu
    @Date 2026-12-19
    """

    def test_every_intensity(self) -> None:
        """Match the original BGR normalization and memory layout exactly."""
        ramp = np.arange(256, dtype=np.uint8).reshape(8, 32)
        pixels = np.stack([ramp, ramp[::-1], ramp[:, ::-1]], axis=2)
        pixels.flags.writeable = False
        scaled = pixels.astype("float32") / 255
        reference = (scaled - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]
        tensor = detector_tensor(pixels)
        self.assertTrue(tensor.flags.c_contiguous)
        np.testing.assert_array_equal(
            tensor, reference.transpose(2, 0, 1)[None].astype("float32"), strict=True
        )

    def test_bounded_workspace(self) -> None:
        """Allow one FP32 channel of scratch plus small indexing overhead."""
        pixels = np.zeros((960, 960, 3), dtype=np.uint8)
        tracemalloc.start()
        try:
            tensor = detector_tensor(pixels)
            peak = tracemalloc.get_traced_memory()[1]
        finally:
            tracemalloc.stop()
        self.assertGreaterEqual(peak, tensor.nbytes)
        self.assertLessEqual(peak, tensor.nbytes + tensor.nbytes // 3 + 256 * 1024)

    def test_rejects_non_bgr_input(self) -> None:
        """Do not accept grayscale or alpha as three-channel evidence."""
        for shape in [(2, 2), (2, 2, 4)]:
            with self.assertRaises(ValueError):
                detector_tensor(np.zeros(shape, dtype=np.uint8))

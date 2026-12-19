"""Prepare PP-OCRv5 detector inputs without image-sized float64 buffers."""

import numpy as np
from numpy.typing import NDArray

# Compute the original normalization once for every possible byte. Keeping the
# original rounding here gives both runtimes identical FP32 detector inputs.
_INTENSITIES = np.arange(256, dtype=np.float32)[:, None] / 255
_NORMALIZED_BGR = (
    (_INTENSITIES - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]
).astype(np.float32)


def detector_tensor(pixels: NDArray[np.uint8]) -> NDArray[np.float32]:
    """Write resized BGR pixels in contiguous NCHW order, one plane at a time."""
    if pixels.dtype != np.uint8 or pixels.ndim != 3 or pixels.shape[2] != 3:
        raise ValueError("expected three-channel uint8 pixels")
    height, width, _ = pixels.shape
    tensor = np.empty((1, 3, height, width), dtype=np.float32)
    for channel in range(3):
        tensor[0, channel] = _NORMALIZED_BGR[pixels[:, :, channel], channel]
    return tensor

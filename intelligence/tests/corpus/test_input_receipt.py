"""Exercise the synthetic input boundary without an OCR runtime."""

from io import BytesIO

import pytest

from .input_receipt import accept_reply, read_verified_input
from .ocr_comparison import frozen_images


def test_complete_read() -> None:
    """The same buffer reaches the stand-in only after EOF and hash validation."""
    image = frozen_images()["phone.png"]
    challenge = b"a" * 32
    for invalid in (b"", image[:10], image[:-1], image + b"x", b"x" + image[1:]):
        with pytest.raises(ValueError):
            read_verified_input(BytesIO(invalid), challenge)
    snapshot, receipt = read_verified_input(BytesIO(image), challenge)
    if snapshot != image or accept_reply(receipt + b"ok", image, challenge) != b"ok":
        pytest.fail("verified reply lost")
    for reply in (b"", b"ok", receipt, receipt[:-1], receipt + b"x" * 1048577):
        with pytest.raises(ValueError):
            accept_reply(reply, image, challenge)
    with pytest.raises(ValueError):
        accept_reply(receipt + b"ok", image, b"b" * 32)
    with pytest.raises(ValueError):
        accept_reply(receipt + b"ok", image[:-1], challenge)


def test_only_three_frozen_images() -> None:
    """Bound the entire stream including a late byte on the largest fixture."""
    for image in frozen_images().values():
        stream = BytesIO(image)
        read_verified_input(stream, b"x" * 32)
        if stream.tell() != len(image):
            pytest.fail("incomplete read")
        with pytest.raises(ValueError):
            read_verified_input(BytesIO(image + b"x"), b"x" * 32)
        with pytest.raises(ValueError):
            read_verified_input(BytesIO(image), b"")

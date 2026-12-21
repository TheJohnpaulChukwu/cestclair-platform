"""Test-only D40 transport. The child needs no file paths or reference answers."""

import hashlib
import hmac
from typing import BinaryIO

# Freeze sizes and hashes outside the child filesystem. No model or decoder import.
_ALLOWED = {
    58777: "38e2535a1c88f0dbe700562c0111a42779676a56ad8b47cc96f75dc169ac525f",
    18840: "2f259f774831880d5289fdf443a9a61194315eeb99477be064ec7e21de344d7c",
    149188: "33bbd62260c30206ce1562c30c0e3f978bbef5e7144e3f0544d245720579978f",
}


def _receipt(image: bytes, challenge: bytes) -> bytes:
    """Bind the exact source to the launcher's fresh 32-byte challenge."""
    digest = hashlib.sha256(image)
    if len(challenge) != 32 or _ALLOWED.get(len(image)) != digest.hexdigest():
        raise ValueError("unexpected synthetic input")
    return challenge + len(image).to_bytes(4) + digest.digest()


def read_verified_input(stream: BinaryIO, challenge: bytes) -> tuple[bytes, bytes]:
    """Read to EOF before returning the only bytes permitted for inference."""
    data = bytearray()
    ceiling = max(_ALLOWED)
    while len(data) <= ceiling:
        block = stream.read(ceiling + 1 - len(data))
        if block == b"":
            image = bytes(data)
            return image, _receipt(image, challenge)
        data.extend(block)
    raise ValueError("oversized synthetic input")


def accept_reply(reply: bytes, image: bytes, challenge: bytes) -> bytes:
    """Check the attempt envelope after clean exit, before body validation."""
    expected = _receipt(image, challenge)
    size = len(expected)
    if not size < len(reply) <= 1048576 or not hmac.compare_digest(
        reply[:size], expected
    ):
        raise ValueError("invalid synthetic completion")
    return reply[size:]

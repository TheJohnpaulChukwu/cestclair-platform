"""Bounded canonical JSON transport for extraction messages."""

import json
from collections.abc import Mapping

from intelligence.extraction.application.frame_validator import validate_frame

MAX_FRAME_BYTES = 1048576


def _compact(value: object) -> bytes:
    """Serialize canonical wire bytes."""
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()


def parse_frame(
    raw: bytes, expected: Mapping[str, str], channel: str
) -> dict[str, object]:
    """Validate bounded bytes against trusted job metadata. Never echo raw data."""
    try:
        if len(raw) > MAX_FRAME_BYTES:
            raise ValueError
        message: object = json.loads(raw.decode("utf-8"))
        if _compact(message) != raw:
            raise ValueError
        validated = validate_frame(message, expected)
        if channel != ("job" if validated["type"] == "job" else "reply"):
            raise ValueError
        return validated
    except (KeyError, TypeError, ValueError, RecursionError, OverflowError):
        raise ValueError("invalid extraction frame") from None


def encode_frame(
    message: Mapping[str, object], expected: Mapping[str, str], channel: str
) -> bytes:
    """Validate worker output before publication."""
    raw = _compact(message)
    parse_frame(raw, expected, channel)
    return raw


def bind_reply(payload: bytes, identity: Mapping[str, str]) -> bytes:
    """The child supplies only a canonical body. Only the manager assigns identity."""
    try:
        body: object = json.loads(payload.decode())
        if (
            not isinstance(body, dict)
            or body.keys() & {"version", *identity}
            or _compact(body) != payload
        ):
            raise ValueError
        return encode_frame({"version": 1, **identity, **body}, identity, "reply")
    except (ValueError, RecursionError, OverflowError, TypeError):
        raise ValueError("invalid decoder reply") from None

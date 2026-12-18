"""Exercise the worker boundary independently of Node."""

import unittest

from intelligence.messaging.extraction_frame_codec import encode_frame, parse_frame

IDS = {"job": "a" * 32, "source": "b" * 32, "attempt": "c" * 32}
ROW = {
    "page": 1,
    "box": [1, 2, 3, 4],
    "amount": "15",
    "issues": ["date", "direction", "description"],
}
RESULT = {
    **IDS,
    "version": 1,
    "type": "result",
    "engine": "fixture",
    "layout": "table",
    "pages": 2,
    "gaps": [2],
    "rows": [ROW, ROW],
}


class ExtractionFrameCodecTests(unittest.TestCase):
    """Check trusted delivery identity and untrusted evidence.

    @author Johnpaul Chukwu
    @Date 2026-12-17
    """

    def test_roundtrip(self) -> None:
        """Preserve repeated rows and valid partial results."""
        for msg, channel in [
            (RESULT, "reply"),
            (
                {
                    **IDS,
                    "version": 1,
                    "type": "job",
                    "storageKey": "d" * 32,
                    "format": "pdf",
                },
                "job",
            ),
            ({**IDS, "version": 1, "type": "error", "code": "limit"}, "reply"),
        ]:
            self.assertEqual(
                parse_frame(encode_frame(msg, IDS, channel), IDS, channel), msg
            )

    def test_invalid(self) -> None:
        """Reject stale attempts, malformed data and contradictory evidence."""
        changes: list[dict[str, object]] = [
            {"attempt": "e" * 32},
            {"rows": [None]},
            {"rows": [{**ROW, "issues": []}]},
            {"rows": [{**ROW, "amount": 10}]},
            {"gaps": [1]},
            {"pages": True},
            {"engine": None},
            {"rows": None},
        ]
        for change in changes:
            with (
                self.subTest(change=change),
                self.assertRaisesRegex(ValueError, "^invalid extraction frame$"),
            ):
                encode_frame({**RESULT, **change}, IDS, "reply")
        for raw in [b"[]", b"\xff", b" " * 1048577, encode_frame(RESULT, IDS, "reply")]:
            with self.assertRaises(ValueError):
                parse_frame(raw, IDS, "job")


def test_claim_identity() -> None:
    """Deliver the same job bytes and identity to a queue consumer."""
    from intelligence.messaging.job_claim import JobClaim

    raw = encode_frame(
        {**IDS, "version": 1, "type": "job", "storageKey": "d" * 32, "format": "pdf"},
        IDS,
        "job",
    )
    claim = JobClaim(IDS, raw, 100, 10, "fixture", 1, "b" * 64)
    if parse_frame(claim.frame, claim.identity, "job")["job"] != IDS["job"]:
        raise AssertionError("claim changed job identity")


def test_optional_layout_and_canonical_bytes() -> None:
    """A missing layout is valid, but alternate encodings of that result are not."""
    import pytest

    result = RESULT.copy()
    del result["layout"]
    raw = encode_frame(result, IDS, "reply")
    if parse_frame(raw, IDS, "reply") != result:
        raise AssertionError("unknown layout changed the result")
    with pytest.raises(ValueError, match=r"^invalid extraction frame$"):
        parse_frame(raw + b" ", IDS, "reply")
    with pytest.raises(ValueError, match=r"^invalid extraction frame$"):
        encode_frame({**result, "rows": [{**ROW, "box": None}]}, IDS, "reply")

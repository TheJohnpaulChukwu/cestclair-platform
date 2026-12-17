"""Compare synthetic evidence without importing application code."""

import json
from pathlib import Path

ROOT = Path(__file__).parent
TUNING = {
    "chequing.pdf": "ledger",
    "statement.jpg": "ledger",
    "scan.pdf": "ledger",
    "mixed.pdf": "ledger",
    "missing.pdf": "gap",
    "phone.png": "phone",
    "poster.png": "other",
    "malformed.pdf": "broken",
    "encrypted.pdf": "locked",
    "unsupported.gif": "unsupported",
}
RESERVED = {"card.pdf": "card", "tablet.jpg": "tablet", "clipped.png": "clip"}
CASES = TUNING | RESERVED


def expected(file: str) -> dict[str, object]:
    """Return a fresh reference by manifest name, never a caller-supplied path."""
    references: dict[str, dict[str, object]] = json.loads(
        (ROOT / "answers.json").read_text(encoding="utf-8")
    )
    return references[CASES[file]]


def compare(file: str, actual: dict[str, object]) -> None:
    """Reject changes to the ordered observations without leaking row data."""
    reference = json.dumps(expected(file), sort_keys=True, allow_nan=False)
    if json.dumps(actual, sort_keys=True, allow_nan=False) != reference:
        raise ValueError("answer mismatch")

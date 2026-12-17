"""Mutate independent truth without invoking a production parser."""

import pytest

from .oracle import compare, expected


@pytest.mark.parametrize(
    "fault",
    [
        "cent",
        "missing",
        "offset",
        "swap",
        "repeat",
        "direction",
        "date",
        "currency",
        "hold",
        "pending",
        "extra",
    ],
)
def test_corruption(fault: str) -> None:
    """Every defect must fail even when printed control totals still match."""
    file = "chequing.pdf"
    result = expected(file)
    rows = result["rows"]
    if not isinstance(rows, list):
        raise TypeError
    match fault:
        case "cent":
            rows[0][5] += 1
        case "missing":
            del rows[0]
        case "offset":
            del rows[2:4]
        case "swap":
            rows.reverse()
        case "repeat":
            rows.append(rows[0])
        case "direction":
            rows[0][5] *= -1
        case "date":
            rows[0][2] = "2026-11-02"
        case "currency":
            result["currency"] = "USD"
        case "hold" | "pending":
            file = "clipped.png" if fault == "hold" else "phone.png"
            result = expected(file)
            result["state"] = "complete"
        case "extra":
            result["unverified"] = True
    with pytest.raises(ValueError, match="answer mismatch"):
        compare(file, result)


def test_frozen_inputs() -> None:
    """Reject drift in any frozen byte or the list of scored examples."""
    import hashlib
    import json

    from .oracle import CASES, RESERVED, ROOT, TUNING

    files = list((ROOT / "v1").iterdir())
    if TUNING.keys() & RESERVED.keys() or {p.name for p in files} != CASES.keys():
        raise AssertionError("invalid partition")
    hashes = {
        p.name: hashlib.sha256(p.read_bytes()).hexdigest()
        for p in [*files, ROOT / "answers.json"]
    }
    if hashes != json.loads((ROOT / "hashes.json").read_text()):
        raise AssertionError("frozen corpus changed")


def test_controls() -> None:
    """Check the hand-calculated posted totals independently in integer cents."""
    from decimal import Decimal

    from .oracle import CASES

    for name in CASES:
        answer = expected(name)
        compare(name, answer)
        rows = answer["rows"]
        if not isinstance(rows, list):
            raise TypeError
        total = 0
        opening = answer.get("opening")
        for row in rows:
            if row[7] == "posted":
                if Decimal(row[4].replace(",", ".")) * 100 != row[5]:
                    raise AssertionError("printed amount disagrees")
                total += row[5]
                if (
                    isinstance(opening, int)
                    and opening + total != Decimal(row[6]) * 100
                ):
                    raise AssertionError("running balance disagrees")
        if answer.get("net") is not None and total != answer["net"]:
            raise AssertionError("posted total disagrees")
        if isinstance(opening, int) and opening + total != answer["closing"]:
            raise AssertionError("closing balance disagrees")


def test_gap_even_when_balances_tie() -> None:
    """Pages one and three cannot prove that page two contained nothing."""
    gap = expected("missing.pdf")
    ledger = expected("chequing.pdf")
    if gap["net"] != ledger["net"] or gap["closing"] != ledger["closing"]:
        raise AssertionError("offsetting omission counterexample lost")
    with pytest.raises(ValueError, match="answer mismatch"):
        compare("missing.pdf", {**gap, "state": "complete", "gaps": []})


def test_unknown_direction_stays_unknown() -> None:
    """An unsigned amount under a clipped heading cannot support a debit."""
    result = expected("clipped.png")
    rows = result["rows"]
    if not isinstance(rows, list):
        raise TypeError
    rows[0][5] = -3500
    with pytest.raises(ValueError, match="answer mismatch"):
        compare("clipped.png", result)


def test_pending_is_not_posted() -> None:
    """Never count pending activity as a settled debit."""
    result = expected("phone.png")
    rows = result["rows"]
    if not isinstance(rows, list):
        raise TypeError
    rows[0][7] = "posted"
    with pytest.raises(ValueError, match="answer mismatch"):
        compare("phone.png", result)

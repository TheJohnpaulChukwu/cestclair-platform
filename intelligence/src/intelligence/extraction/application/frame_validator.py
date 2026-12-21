"""Version 1 worker messages. This module performs no I/O or ledger operations."""

import re
import unicodedata
from collections.abc import Mapping
from typing import TypeGuard

_FIELDS = {
    "description",
    "amount",
    "date",
    "posted",
    "heading",
    "currency",
    "status",
    "originalAmount",
    "originalCurrency",
    "rate",
    "balance",
}
_ISSUES = {
    "date",
    "description",
    "amount",
    "direction",
    "currency",
    "layout",
    "conflict",
    "status",
}
_ERRORS = {
    "unreadable",
    "unsupported",
    "encrypted",
    "limit",
    "timeout",
    "unavailable",
    "no_rows",
}
_BASE = {"type", "version", "job", "source", "attempt"}


def _require(condition: object) -> None:
    """Reject invalid data without exposing content."""
    if not condition:
        raise ValueError("invalid extraction frame")


def _is_valid_identifier(value: object) -> bool:
    """Check an opaque delivery identifier."""
    return isinstance(value, str) and bool(re.fullmatch("[a-f0-9]{32}", value))


def _is_string_keyed_record(value: object) -> TypeGuard[dict[str, object]]:
    """Identify JSON objects with string keys."""
    return isinstance(value, dict) and all(isinstance(k, str) for k in value)


def _check_row(row: object, pages: int, gaps: set[int]) -> None:
    """Validate printed evidence and explicitly missing fields."""
    if not _is_string_keyed_record(row):
        raise ValueError
    _require(row.keys() <= _FIELDS | {"page", "box", "issues", "confidenceBps"})
    score = row.get("confidenceBps", 0)
    _require(type(score) is int and 0 <= score <= 10000)
    page, box, issues = row["page"], row["box"], row["issues"]
    _require(type(page) is int and 1 <= page <= pages and page not in gaps)
    if not isinstance(box, list) or not isinstance(issues, list):
        raise ValueError
    _require(len(box) == 4 and all(type(x) is int for x in box))
    _require(0 <= box[0] < box[2] <= 10000 and 0 <= box[1] < box[3] <= 10000)
    _require(type(issues) is list and len(issues) <= 8 and set(issues) <= _ISSUES)
    _require("description" in row or "amount" in row)
    for field in _FIELDS & row.keys():
        value = row[field]
        if not isinstance(value, str):
            raise ValueError
        _require(all(unicodedata.category(c) != "Cc" for c in value))
        _require(len(value.encode("utf-16-le")) <= 1024)
        _require(any(c != chr(0xFEFF) and not c.isspace() for c in value))
    for field in ("description", "amount", "date", "heading"):
        _require(
            field in row or ("direction" if field == "heading" else field) in issues
        )


def validate_frame(message: object, expected: Mapping[str, str]) -> dict[str, object]:
    """Match the message to its claim before accepting any evidence."""
    if not _is_string_keyed_record(message):
        raise ValueError
    _require(type(message["version"]) is int)
    _require(message["version"] == 1)
    for key in ("job", "source", "attempt"):
        _require(_is_valid_identifier(message[key]) and message[key] == expected[key])
    kind = message["type"]
    if kind == "job":
        _require(message.keys() == _BASE | {"storageKey", "format"})
        _require(
            _is_valid_identifier(message["storageKey"])
            and message["format"] in {"png", "jpeg", "pdf"}
        )
    elif kind == "error":
        _require(message.keys() == _BASE | {"code"} and message["code"] in _ERRORS)
    else:
        _require(
            kind == "result"
            and message.keys() - {"layout", "accountHint"}
            == _BASE | {"pages", "engine", "rows", "gaps"}
        )
        _require(
            isinstance(label := message["engine"], str)
            and re.fullmatch("[a-zA-Z0-9._-]{1,64}", label)
        )
        if "layout" in message:
            _require(
                isinstance(label := message["layout"], str)
                and re.fullmatch("[a-zA-Z0-9._-]{1,64}", label)
            )
        _require(
            message.get("accountHint", "unknown")
            in {"card", "chequing", "savings", "unknown"}
        )
        pages, rows, gaps = message["pages"], message["rows"], message["gaps"]
        if (
            type(pages) is not int
            or not isinstance(rows, list)
            or not isinstance(gaps, list)
        ):
            raise ValueError
        _require(1 <= pages <= 500)
        _require(type(gaps) is list and len(set(gaps)) == len(gaps) <= 500)
        _require(all(type(p) is int and 1 <= p <= pages for p in gaps))
        _require(type(rows) is list and 1 <= len(rows) <= 1000)
        missing = set(gaps)
        for row in rows:
            _check_row(row, pages, missing)
    return message

"""Check the V2.2 handoff before any financial interpretation."""

import json
from dataclasses import replace
from io import BytesIO

import pytest

from intelligence.extraction.domain.pdf_pagination import PDFPagination
from intelligence.extraction.domain.region_evidence import RegionEvidence
from intelligence.extraction.infrastructure.pdfplumber_extractor import (
    PdfplumberExtractor,
)
from intelligence.financial_layout.page_layout import PageLayout
from intelligence.financial_layout.recognition import recognize_page
from intelligence.financial_layout.transaction_row import TransactionRow
from intelligence.messaging.document_reply import document_reply
from intelligence.messaging.extraction_frame_codec import bind_reply
from tests.corpus.oracle import ROOT

IDENTITY = {"job": "1" * 32, "source": "2" * 32, "attempt": "3" * 32}
ROW = TransactionRow(
    page=1,
    box=(100, 200, 700, 400),
    date="12/03",
    posted=None,
    description="Market",
    amount="35.00",
    heading=None,
    balance=None,
    currency="USD",
    status=None,
    issues=frozenset({"date", "direction"}),
)
PAGE = PageLayout((ROW,), "generic-v1", "unknown", False)


def test_gap_survives_transport() -> None:
    """The second physical page is printed page three. Keep duplicate charges."""
    pdf = PdfplumberExtractor().extract(BytesIO((ROOT / "v1/missing.pdf").read_bytes()))
    layouts = [
        recognize_page(p.number, tuple(RegionEvidence(w, "embedded") for w in p.words))
        for p in pdf.pages
    ]
    reply = json.loads(
        bind_reply(document_reply(layouts, "pdf", pdf.pagination), IDENTITY)
    )
    if (
        reply["pages"] != 3
        or reply["gaps"] != [2]
        or [r["page"] for r in reply["rows"]] != [1, 1, 3, 3]
    ):
        pytest.fail("printed page gap lost")
    first, second = reply["rows"][:2]
    if first["amount"] != second["amount"] or first["box"] == second["box"]:
        pytest.fail("repeated transactions merged")


def test_partial_and_foreign_evidence() -> None:
    """No inferred year, sign, conversion or status."""
    body = document_reply([PAGE], "fixture")
    if json.loads(body)["rows"] != [
        {
            "page": 1,
            "box": list(ROW.box),
            "date": "12/03",
            "amount": "35.00",
            "description": "Market",
            "currency": "USD",
            "issues": ["currency", "date", "direction", "status"],
        }
    ]:
        pytest.fail("critical uncertainty missing")
    bind_reply(body, IDENTITY)


def test_fx_and_incomplete_document() -> None:
    """An unreadable page must survive alongside readable evidence."""
    row = replace(ROW, fx="USD 10.00 x 1.375", currency="CAD", posted="2026-12-02")
    layout = replace(PAGE, rows=(row,))
    empty = replace(PAGE, rows=(), has_unreadable_areas=True)
    body = document_reply([layout, empty], "fixture", PDFPagination((), None))
    evidence = json.loads(bind_reply(body, IDENTITY))["rows"][0]
    if [
        evidence[k] for k in ("originalCurrency", "originalAmount", "rate", "posted")
    ] != ["USD", "10.00", "1.375", "2026-12-02"] or "layout" not in evidence["issues"]:
        pytest.fail("partial document reported complete")


@pytest.mark.parametrize(
    ("unreadable", "code"), [(True, "unreadable"), (False, "no_rows")]
)
def test_empty_document(unreadable: bool, code: str) -> None:
    """Distinguish no credible observations from unreadable input."""
    body = document_reply(
        [replace(PAGE, rows=(), has_unreadable_areas=unreadable)], "fixture"
    )
    if json.loads(body) != {"type": "error", "code": code}:
        pytest.fail("unexpected terminal code")


def test_refuse_wrong_page_or_overflow() -> None:
    """A broken mapping or oversized document cannot publish a prefix."""
    with pytest.raises(ValueError):
        document_reply([PAGE], "fixture", PDFPagination((1, 3), (2,)))
    with pytest.raises(ValueError):
        document_reply([replace(PAGE, rows=(replace(ROW, page=2),))], "fixture")
    if json.loads(document_reply([replace(PAGE, rows=(ROW,) * 1001)], "fixture")) != {
        "type": "error",
        "code": "limit",
    }:
        pytest.fail("silently lost overflow")


def test_delivery_budget_and_conflicting_accounts() -> None:
    """Count the whole reply and never pick an account from conflicting pages."""
    dense = replace(ROW, description="食" * 512)
    body = document_reply([replace(PAGE, rows=(dense,) * 700)], "fixture")
    if json.loads(body) != {"type": "error", "code": "limit"}:
        pytest.fail("oversized multibyte payload escaped")
    pages = [
        replace(PAGE, account_hint="card"),
        replace(PAGE, account_hint="savings", rows=(replace(ROW, page=2),)),
    ]
    reply = json.loads(bind_reply(document_reply(pages, "fixture"), IDENTITY))
    if reply["accountHint"] != "unknown" or any(
        "conflict" not in row["issues"] for row in reply["rows"]
    ):
        pytest.fail("contradiction resolved without evidence")
    with pytest.raises(ValueError, match="exchange"):
        document_reply([replace(PAGE, rows=(replace(ROW, fx="invalid"),))], "fixture")

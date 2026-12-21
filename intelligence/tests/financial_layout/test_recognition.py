"""Compare positioned evidence before normalization or matching."""

from io import BytesIO

import pytest

from intelligence.extraction.domain.extracted_text_region import ExtractedTextRegion
from intelligence.extraction.domain.region_evidence import RegionEvidence
from intelligence.extraction.infrastructure.pdfplumber_extractor import (
    PdfplumberExtractor,
)
from intelligence.financial_layout.recognition import recognize_page
from tests.corpus.oracle import ROOT


def line(top: int, *cells: tuple[int, str]) -> list[RegionEvidence]:
    """Create one OCR baseline with mild vertical jitter."""
    return [
        RegionEvidence(
            ExtractedTextRegion(
                text, (left, top + i * 5, left + 800, top + 200 + i * 5), 9400
            ),
            "ocr",
        )
        for i, (left, text) in enumerate(cells)
    ]


def test_equivalent_page_locators() -> None:
    """A distinct physical locator is required even for identical purchases."""
    pdf = PdfplumberExtractor().extract(
        BytesIO((ROOT / "v1/chequing.pdf").read_bytes())
    )
    expected = [
        ("2026-11-01", "Cedar Mill", "-12.50", "987.50"),
        ("2026-11-01", "Cedar Mill", "-12.50", "975.00"),
        ("2026-11-02", "Orchard", "-40.00", "935.00"),
        ("2026-11-03", "Orchard refund", "+40.00", "975.00"),
        ("2026-11-29", "Stipend", "+100.00", "1075.00"),
        ("2026-11-30", "Cedar Mill", "-12.50", "1062.50"),
    ]
    for page in pdf.pages:
        result = recognize_page(
            page.number, tuple(RegionEvidence(w, "embedded") for w in page.words)
        )
        if result.state != "recognized" or len(result.rows) != 2:
            pytest.fail("unexpected PDF rows")
        for slot, row in enumerate(result.rows):
            if (row.date, row.description, row.amount, row.balance) != expected[
                2 * (page.number - 1) + slot
            ]:
                pytest.fail("incorrect evidence at PDF locator")
            if (
                row.page != page.number
                or row.box[1] != (4367, 5897)[slot]
                or row.currency != "CAD"
            ):
                pytest.fail("lost source")
    screenshot = line(
        100,
        (300, "Date"),
        (2300, "Description"),
        (5600, "Withdrawals"),
        (8500, "Balance"),
    )
    for top, balance in [(600, "987.50"), (1200, "975.00")]:
        screenshot += line(
            top,
            (300, "2026-11-01"),
            (2300, "Cedar Mill"),
            (5600, "-12.50"),
            (8500, balance),
        )
    rows = recognize_page(1, tuple(reversed(screenshot))).rows
    if [(r.date, r.description, r.amount, r.balance) for r in rows] != expected[:2]:
        pytest.fail("different screenshot observations")


def test_group_boundary_and_wrap() -> None:
    """A new section ends date inheritance even on the same page."""
    regions = (
        line(100, (200, "PENDING"), (2500, "2026-12-02"))
        + line(500, (200, "Northern Ridge"), (8000, "-64.00"))
        + line(730, (200, "Bicycle Workshop"))
        + line(1300, (200, "POSTED"))
        + line(1700, (200, "Maple Bay"), (8000, "-12.50"))
    )
    result = recognize_page(1, tuple(regions))
    first, second = result.rows
    if (
        first.description != "Northern Ridge Bicycle Workshop"
        or first.status != "PENDING"
        or first.box[3] != 930
        or first.date != "2026-12-02"
    ):
        pytest.fail("bad wrap or group")
    if (
        second.date is not None
        or "date" not in second.issues
        or result.state != "incomplete"
    ):
        pytest.fail("date crossed section")


def test_french_fx_and_posting() -> None:
    """Preserve roles and original exchange evidence without converting money."""
    regions = line(
        100,
        (200, "Date"),
        (2000, "Date de traitement"),
        (4000, "Libellé"),
        (6400, "Débit"),
        (8600, "Solde"),
    )
    regions += line(
        500,
        (200, "2026-12-01"),
        (2000, "2026-12-02"),
        (4000, "Café"),
        (6400, "-13,75"),
        (8600, "986,25"),
    )
    regions += line(790, (4000, "USD 10.00 x 1.375"))
    (row,) = recognize_page(1, tuple(regions)).rows
    if (
        row.date,
        row.posted,
        row.description,
        row.amount,
        row.heading,
        row.balance,
        row.fx,
    ) != (
        "2026-12-01",
        "2026-12-02",
        "Café",
        "-13,75",
        "Débit",
        "986,25",
        "USD 10.00 x 1.375",
    ):
        pytest.fail("mixed financial roles")


def test_unknown_alignment_and_nonfinancial() -> None:
    """An institution label is unnecessary. A date and distance are insufficient."""
    rows = line(100, (200, "2026-11-02"), (2200, "A"), (7000, "-12.50"))
    rows += line(500, (200, "2026-11-03"), (2200, "B"), (7020, "+15.00"))
    result = recognize_page(1, tuple(rows))
    if (
        result.state != "recognized"
        or result.account_hint != "unknown"
        or len(result.rows) != 2
    ):
        pytest.fail("generic alignment lost")
    poster = line(100, (100, "2026-11-01")) + line(
        600, (100, "Walk"), (3000, "35.00 km")
    )
    if recognize_page(1, tuple(poster)).state != "no_rows":
        pytest.fail("accepted poster")


def test_hold_uncertain_sign_date_and_heading() -> None:
    """Never guess a missing year or a direction from a conflicting header."""
    regions = line(100, (100, "Date"), (2000, "Description"), (7000, "Credit"))
    regions += line(500, (100, "12/02"), (2000, "A"), (7000, "-12.50"))
    regions += line(900, (100, "2026-12-03"), (2000, "B"), (9200, "35.00"))
    first, second = recognize_page(1, tuple(regions)).rows
    if (
        not {"date", "conflict"} <= set(first.issues)
        or "direction" not in second.issues
    ):
        pytest.fail("unsafe inference")


@pytest.mark.parametrize(
    ("title", "layout", "account"),
    [
        ("RBC Mobile", "rbc-mobile-v1", "unknown"),
        ("RBC Chequing", "rbc-chequing-v1", "chequing"),
        ("RBC Savings", "rbc-savings-v1", "savings"),
        ("RBC Visa", "rbc-card-v1", "card"),
    ],
)
def test_optional_rules(title: str, layout: str, account: str) -> None:
    """Hints cannot silently override printed evidence."""
    regions = line(100, (100, title)) + line(
        500, (100, "2026-11-01"), (2000, "Harbour"), (7000, "-11.50")
    )
    result = recognize_page(1, tuple(regions), account_hint="savings")
    if result.layout != layout or result.account_hint != (
        account if account != "unknown" else "savings"
    ):
        pytest.fail("lost version or source hint")
    if ("conflict" in result.rows[0].issues) != (account in {"chequing", "card"}):
        pytest.fail("hint conflict lost")


def test_hidden_disagreement_and_missing_amount() -> None:
    """Retain review flags even when the displayed amount appears valid."""
    regions = line(100, (100, "Date"), (2300, "Description"), (7200, "Montant"))
    regions += line(500, (100, "2026-12-01"), (2300, "Store"), (7200, "+15.00"))
    amount = regions[-1].reading
    regions[-1] = RegionEvidence(amount, "ocr", (amount._replace(text="-15.00"),))
    regions += line(1000, (100, "2026-12-02"), (2300, "Second"))
    first, second = recognize_page(1, tuple(regions)).rows
    if (
        "conflict" not in first.issues
        or second.amount is not None
        or "amount" not in second.issues
    ):
        pytest.fail("partial evidence discarded")


def test_noise_between_merchant_lines_and_detached_sign() -> None:
    """Noise inside a merchant must not cancel a wrap or erase a nearby sign."""
    regions = line(100, (200, "2026-12-01")) + line(
        500, (200, "North"), (7200, "-64.00")
    )
    regions += line(610, (1900, "-")) + line(710, (200, "Ridge"))
    regions += line(1500, (200, "Merchant"), (6350, "-"), (7200, "35.00"))
    first, second = recognize_page(1, tuple(regions)).rows
    if first.description != "North Ridge" or second.amount != "-35.00":
        pytest.fail("punctuation changed direction or blocked wrap")


def test_posting_only_and_split_fx() -> None:
    """A posting date alone must not silently become the transaction date."""
    cells = line(100, (100, "Posting date"), (2300, "Description"), (7000, "Amount"))
    cells += line(500, (100, "2026-11-01"), (2300, "Harbour"), (7000, "-13.75"))
    cells += line(800, (2300, "USD"), (3200, "10.00"), (4200, "x"), (5000, "1.375"))
    (row,) = recognize_page(1, tuple(cells)).rows
    if (
        row.date is not None
        or row.posted != "2026-11-01"
        or row.fx != "USD 10.00 x 1.375"
        or "date" not in row.issues
    ):
        pytest.fail("incorrect date role or split FX")


def test_conflicting_date_group_and_unreadable_area() -> None:
    """A hidden contradiction cannot be resolved by inheriting a date."""
    date = line(100, (200, "2026-12-01"))[0].reading
    group = RegionEvidence(date, "ocr", (date._replace(text="2026-12-02"),))
    (row,) = recognize_page(
        1, (group, *line(600, (100, "Merchant"), (7000, "-13.75")))
    ).rows
    if (
        "conflict" not in row.issues
        or recognize_page(1, (), unreadable=True).state != "incomplete"
    ):
        pytest.fail("unresolved evidence lost")


def test_duplicate_column_cues_and_incomplete_money() -> None:
    """Two labels on one column and multiple values require review."""
    cells = line(
        100, (100, "Date"), (2000, "Description"), (6000, "Debit"), (6000, "Credit")
    )
    cells += line(600, (100, "2026-12-03"), (2000, "Harbour"), (6000, "-10.00"))
    cells += line(
        1100, (100, "2026-12-04"), (2000, "Lake"), (6000, "+1.00"), (8000, "+2.00")
    )
    first, second = recognize_page(1, tuple(cells)).rows
    if (
        "conflict" not in first.issues
        or "amount" not in second.issues
        or second.amount is not None
    ):
        pytest.fail("ambiguous column treated as certain")


def test_date_boundary_and_numeric_merchant() -> None:
    """A dated row ends a previous group. Keep numerals in the merchant."""
    cells = line(100, (100, "2026-12-01")) + line(
        600, (100, "Market"), (1200, "24"), (7000, "-5.00")
    )
    cells += line(1100, (100, "2026-12-02"), (2000, "Lake"), (7000, "-6.00"))
    cells += line(1600, (100, "Dock"), (7000, "-9.00"))
    result = recognize_page(1, tuple(cells))
    if result.rows[0].description != "Market 24" or any(
        row.description == "Dock" and row.date for row in result.rows
    ):
        pytest.fail("lost merchant number or inherited stale date")


def test_conflicting_currency_and_date_like_merchant() -> None:
    """An arbitrary word plus digits is not a calendar date."""
    cells = line(100, (100, "CAD")) + line(
        500, (100, "2026-12-01"), (2000, "Studio 54"), (5000, "USD"), (7000, "-5.00")
    )
    (row,) = recognize_page(1, tuple(cells)).rows
    if row.description != "Studio 54" or "currency" not in row.issues:
        pytest.fail("ambiguous currency or merchant lost")


def test_combined_description_limit() -> None:
    """Combining valid fragments cannot bypass the evidence field limit."""
    cells = line(100, (100, "2026-12-01"), (2500, "a" * 510), (7000, "-10.00"))
    cells += line(400, (2500, "Bay"))
    with pytest.raises(ValueError, match="limit"):
        recognize_page(1, tuple(cells))


def test_clipped_unsigned_mobile_and_month_name() -> None:
    """A mobile row without its sign remains reviewable at an unknown bank."""
    cells = line(100, (100, "Décembre 2, 2026"), (2500, "Port"), (7100, "35.00"))
    (row,) = recognize_page(1, tuple(cells)).rows
    if (
        row.amount != "35.00"
        or row.date != "Décembre 2, 2026"
        or "direction" not in row.issues
    ):
        pytest.fail("unsigned observation accepted")

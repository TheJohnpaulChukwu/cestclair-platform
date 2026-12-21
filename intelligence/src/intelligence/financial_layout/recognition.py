"""Reconstruct a single displayed page without storing or matching observations."""

import re
from dataclasses import replace

from intelligence.financial_layout import headings
from intelligence.financial_layout.geometry import Line, baselines, bounds, left
from intelligence.financial_layout.money_columns import (
    MONEY,
    SIGNS,
    monetary_cells,
    resolve_columns,
)
from intelligence.financial_layout.page_layout import PageLayout
from intelligence.financial_layout.transaction_row import TransactionRow

MONTH = (
    r"(?:jan(?:uary|vier)?|feb(?:ruary)?|févr(?:ier)?|mar(?:ch|s)?|apr(?:il)?|avr(?:il)?|"
    r"may|mai|juin|jun(?:e)?|jul(?:y)?|juil(?:let)?|aug(?:ust)?|août|sept?(?:ember|embre)?|"
    r"oct(?:ober|obre)?|nov(?:ember|embre)?|dec(?:ember)?|déc(?:embre)?)\.?"
)
DATE = re.compile(
    r"\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[/-]\d{1,2}(?:[/-]\d{4})?"
    rf"|\d{{1,2}} {MONTH}(?: \d{{4}})?|{MONTH} \d{{1,2}}(?:,? \d{{4}})?",
    re.I,
)
FX = re.compile(r"[A-Z]{3} [\d.,]+ [x\u00d7@] [\d.,]+", re.I)
STATUSES = {"pending", "posted", "en attente", "comptabilisé", "comptabilisée"}
CONTROLS = (
    "opening balance",
    "closing balance",
    "solde initial",
    "solde final",
    "total ",
    "page ",
    "posted activity",
)
CURRENCIES = {"CAD", "EUR", "USD", "GBP"}


def _aligned(lines: list[Line]) -> set[int]:
    """Count recurring amount positions on separate dated lines without headings."""
    seen: set[int] = set()
    repeated: set[int] = set()
    for line in lines:
        if not any(DATE.fullmatch(cell.reading.text) for cell in line):
            continue
        positions = {left(c) // 250 for c in line if MONEY.fullmatch(c.reading.text)}
        for position in positions:
            nearby = seen & {position - 1, position, position + 1}
            if nearby:
                repeated.update(nearby | {position})
        seen.update(positions)
    return repeated


def _extend(row: TransactionRow, line: Line, text: str) -> TransactionRow:
    box = bounds([row.box, *(c.reading.box for c in line)])
    issues = row.issues
    if any(c.conflict for c in line):
        issues = issues | {"conflict"}
    if FX.fullmatch(text):
        return replace(row, box=box, fx=text, issues=issues)
    return replace(row, box=box, description=f"{row.description} {text}", issues=issues)


def _dates(
    line: Line, posting_left: int | None, group_date: str | None, issues: set[str]
) -> tuple[str | None, str | None]:
    posted = None
    dates = []
    for cell in line:
        token = cell.reading.text
        if not DATE.fullmatch(token):
            continue
        if (
            posting_left is not None
            and abs(left(cell) - posting_left) < 500
            and posted is None
        ):
            posted = token
        else:
            dates.append(token)
    date = dates[0] if dates else group_date
    if len(dates) > 1 or not date or not re.search(r"\d{4}", date):
        issues.add("date")
    return date, posted


def recognize_page(
    page: int, regions: Line, *, account_hint: str = "unknown", unreadable: bool = False
) -> PageLayout:
    """Scope column, status and date inheritance to this page and section."""
    lines = list(baselines(regions))
    layout, account, conflict = headings.profile(lines, account_hint)
    aligned = _aligned(lines)
    columns: Line = ()
    rows: list[TransactionRow] = []
    group_date = status = currency = None
    continuation_left = None
    header_conflict = group_conflict = False
    posting_left: int | None = None
    for line in lines:
        # OCR sometimes emits a second detection inside the preceding merchant.
        # Keep punctuation on monetary lines where it may carry the sign.
        if rows and not any(MONEY.fullmatch(c.reading.text) for c in line):
            line = tuple(
                c
                for c in line
                if c.reading.text not in SIGNS or c.reading.box[1] >= rows[-1].box[3]
            )
            if not line:
                continue
        tokens = [c.reading.text for c in line]
        text = " ".join(tokens)
        disputed = any(c.conflict for c in line)
        if text.casefold().startswith(CONTROLS) or any(
            t.startswith("Page ") for t in tokens
        ):
            group_date = status = continuation_left = None
            group_conflict = False
            columns = ()
            posting_left = None
            header_conflict = False
            continue
        header = headings.column_header(line)
        if header:
            columns, posting_left, header_conflict = header
            group_conflict = False
            group_date = status = continuation_left = None
            continue
        dates = [t for t in tokens if DATE.fullmatch(t)]
        amounts = monetary_cells(line)
        state = next((t for t in tokens if t.casefold() in STATUSES), None)
        if not amounts and (state or (dates and len(tokens) == 1)):
            group_conflict = disputed
            status = state
            group_date = dates[0] if dates else None
            continuation_left = None
            continue
        if (not amounts and not dates) or FX.fullmatch(text):
            if (
                continuation_left is not None
                and abs(left(line[0]) - continuation_left) <= 350
                and line[0].reading.box[1] - rows[-1].box[3]
                <= 2 * (line[0].reading.box[3] - line[0].reading.box[1])
            ):
                rows[-1] = _extend(rows[-1], line, text)
            else:
                group_date = status = continuation_left = None
                group_conflict = False
                currency = next((t for t in tokens if t in CURRENCIES), currency)
            continue
        details = [
            c
            for c in line
            if not DATE.fullmatch(c.reading.text)
            and c.reading.text not in CURRENCIES
            and c.reading.text != state
            and not MONEY.fullmatch(c.reading.text)
            and any(ch.isalnum() for ch in c.reading.text)
        ]
        has_context = bool(dates or group_date or status or rows)
        table_candidate = bool(columns and (details or amounts))
        list_candidate = bool(has_context and amounts and (details or group_date))
        if not table_candidate and not list_candidate:
            continue
        if dates:
            group_date = None
            group_conflict = False
        issues = set()
        row_currency = next((t for t in tokens if t in CURRENCIES), currency)
        if currency and row_currency != currency:
            issues.add("currency")
        if conflict or header_conflict or group_conflict or disputed:
            issues.add("conflict")
        date, posted = _dates(line, posting_left, group_date, issues)
        if not details:
            issues.add("description")
        amount, heading, balance = resolve_columns(amounts, columns, issues)
        if (
            not columns
            and not group_date
            and amount
            and not amount.startswith(SIGNS)
            and left(amounts[0]) // 250 not in aligned
        ):
            issues.add("layout")
        rows.append(
            TransactionRow(
                page=page,
                box=bounds([c.reading.box for c in line]),
                date=date,
                posted=posted,
                description=" ".join(c.reading.text for c in details),
                amount=amount,
                heading=heading,
                balance=balance,
                currency=row_currency,
                status=state or status,
                issues=frozenset(issues),
            )
        )
        continuation_left = left(details[0]) if details else None
    return PageLayout(tuple(rows), layout, account, unreadable)

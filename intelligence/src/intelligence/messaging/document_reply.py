"""Project one completed document into a v1 decoder body without delivery identity."""

import json
from collections.abc import Sequence

from intelligence.extraction.domain.pdf_pagination import PDFPagination
from intelligence.financial_layout.page_layout import PageLayout
from intelligence.financial_layout.transaction_row import TransactionRow
from intelligence.messaging.extraction_frame_codec import MAX_FRAME_BYTES

# The manager adds a version and three fixed-width v1 identity fields.
_IDENTITY = dict.fromkeys(("job", "source", "attempt"), "0" * 32)
_ENVELOPE_BYTES = (
    len(json.dumps({"version": 1, **_IDENTITY}, separators=(",", ":"))) - 1
)


def _observation(
    row: TransactionRow, printed_page: int, document_issues: set[str]
) -> dict[str, object]:
    issues = document_issues.union(row.issues)
    fields = {
        "date": row.date,
        "posted": row.posted,
        "description": row.description,
        "amount": row.amount,
        "heading": row.heading,
        "balance": row.balance,
        "currency": row.currency,
        "status": row.status,
    }
    for name in ("description", "amount", "date", "status"):
        if not fields[name]:
            issues.add(name)
    if not row.heading:
        issues.add("direction")
    if row.currency != "CAD":
        issues.add("currency")
    if row.fx:
        parts = row.fx.split()
        if len(parts) != 4 or parts[2].casefold() not in {"x", "@", "\u00d7"}:
            raise ValueError("unrepresentable exchange evidence")
        fields.update(originalCurrency=parts[0], originalAmount=parts[1], rate=parts[3])
    return {
        "page": printed_page,
        "box": list(row.box),
        "issues": sorted(issues),
        **{k: v for k, v in fields.items() if v},
    }


def document_reply(
    layouts: Sequence[PageLayout], engine: str, pagination: PDFPagination | None = None
) -> bytes:
    """Use printed numbers only when reliable. The manager binds and validates the body."""
    count = len(layouts)
    if not 1 <= count <= 500 or sum(len(page.rows) for page in layouts) > 1000:
        return b'{"type":"error","code":"limit"}'
    numbers = tuple(range(1, count + 1))
    gaps: tuple[int, ...] = ()
    issues: set[str] = set()
    if pagination is not None:
        if pagination.gaps is None:
            issues.add("layout")
        else:
            numbers, gaps = pagination.numbers, pagination.gaps
            total = count + len(gaps)
            if (
                len(numbers) != count
                or total > 500
                or tuple(sorted(numbers)) != numbers
                or sorted(numbers + gaps) != list(range(1, total + 1))
            ):
                raise ValueError("invalid page mapping")
    if any(page.has_unreadable_areas or not page.rows for page in layouts):
        issues.add("layout")
    profiles = {page.layout for page in layouts}
    accounts = {page.account_hint for page in layouts} - {"unknown"}
    if len(accounts) > 1:
        issues.add("conflict")
    rows = []
    for physical, (page, printed) in enumerate(zip(layouts, numbers, strict=True), 1):
        for row in page.rows:
            if row.page != physical:
                raise ValueError("invalid source locator")
            rows.append(_observation(row, printed, issues))
    if not rows:
        if any(page.has_unreadable_areas for page in layouts):
            return b'{"type":"error","code":"unreadable"}'
        return b'{"type":"error","code":"no_rows"}'
    body = {
        "type": "result",
        "pages": count + len(gaps),
        "gaps": gaps,
        "engine": engine,
        "layout": next(iter(profiles)) if len(profiles) == 1 else "mixed-v1",
        "accountHint": next(iter(accounts)) if len(accounts) == 1 else "unknown",
        "rows": rows,
    }
    payload = json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode()
    if len(payload) + _ENVELOPE_BYTES > MAX_FRAME_BYTES:
        return b'{"type":"error","code":"limit"}'
    return payload

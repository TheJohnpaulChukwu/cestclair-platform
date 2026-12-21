"""Assign printed monetary tokens to columns. Never calculate a value."""

import re

from intelligence.extraction.domain.region_evidence import RegionEvidence
from intelligence.financial_layout import headings
from intelligence.financial_layout.geometry import Line, left

MONEY = re.compile(r"[+\u2212-]?\$?\d[\d ,.]*[.,]\d{2}")
SIGNS = ("+", "-", "\u2212")


def monetary_cells(line: Line) -> list[RegionEvidence]:
    """Join a detached sign only when adjacent to the unsigned value."""
    cells = []
    for index, cell in enumerate(line):
        reading = cell.reading
        if not MONEY.fullmatch(reading.text):
            continue
        if index and not reading.text.startswith(SIGNS):
            previous = line[index - 1].reading
            if previous.text in SIGNS and 0 <= left(cell) - previous.box[2] <= 150:
                cell = RegionEvidence(
                    reading._replace(text=previous.text + reading.text),
                    cell.source,
                    cell.alternatives,
                )
        cells.append(cell)
    return cells


def resolve_columns(
    cells: list[RegionEvidence], columns: Line, issues: set[str]
) -> tuple[str | None, str | None, str | None]:
    """Hold competing amounts and preserve balance separately."""
    values = []
    balances = []
    for cell in cells:
        heading = None
        if columns:
            heading = min(
                columns, key=lambda column: abs(left(column) - left(cell))
            ).reading.text
        if heading and heading.casefold() in headings.BALANCES:
            balances.append(cell.reading.text)
        else:
            values.append((cell, heading))
    if len(balances) > 1:
        issues.add("conflict")
    balance = balances[0] if len(balances) == 1 else None
    if len(values) != 1:
        issues.add("amount")
        return None, None, balance
    cell, heading = values[0]
    amount = cell.reading.text
    label = (heading or "").casefold()
    if (amount.startswith(("-", "\u2212")) and label in headings.CREDITS) or (
        amount.startswith("+") and label in headings.DEBITS
    ):
        issues.add("conflict")
    clipped = left(cell) == 0 or cell.reading.box[2] == 10000
    if clipped or (
        not amount.startswith(SIGNS) and label not in headings.CREDITS | headings.DEBITS
    ):
        issues.add("direction")
    return amount, heading, balance

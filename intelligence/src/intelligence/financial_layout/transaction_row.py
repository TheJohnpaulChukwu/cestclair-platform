"""Printed evidence from one physical observation."""

from dataclasses import dataclass

from intelligence.extraction.domain.region_evidence import Box


@dataclass(frozen=True)
class TransactionRow:
    """Retain printed tokens without resolving dates, direction or financial identity.

    @author Johnpaul Chukwu
    @Date 2026-12-20
    """

    page: int
    box: Box
    date: str | None
    posted: str | None
    description: str
    amount: str | None
    heading: str | None
    balance: str | None
    currency: str | None
    status: str | None
    issues: frozenset[str]
    fx: str | None = None

    def __post_init__(self) -> None:
        """Refuse oversized joined evidence without silently shortening it."""
        if any(
            len(value.encode("utf-16-le")) > 1024
            for value in (self.description, self.fx or "", self.amount or "")
        ):
            raise ValueError("row field limit")

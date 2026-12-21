"""Page-local recognition outcome."""

from dataclasses import dataclass
from typing import Literal

from intelligence.financial_layout.transaction_row import TransactionRow


@dataclass(frozen=True)
class PageLayout:
    """Describe the source independently of the user's account selection.

    @author Johnpaul Chukwu
    @Date 2026-12-20
    """

    rows: tuple[TransactionRow, ...]
    layout: str
    account_hint: str
    has_unreadable_areas: bool

    @property
    def state(self) -> Literal["recognized", "incomplete", "no_rows"]:
        """An empty page with unresolved evidence is inconclusive."""
        if self.has_unreadable_areas or any(row.issues for row in self.rows):
            return "incomplete"
        return "recognized" if self.rows else "no_rows"

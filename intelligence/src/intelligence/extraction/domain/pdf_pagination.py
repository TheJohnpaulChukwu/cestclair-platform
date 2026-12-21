"""Assess printed page controls without inferring financial completeness."""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass

from intelligence.config.app_config import APP_CONFIG

_PAGE_LABEL = re.compile(r"\bPage\s+([0-9]{1,3})\s*(?:of|sur|/)\s*([0-9]{1,3})\b", re.I)


@dataclass(frozen=True)
class PDFPagination:
    """Map physical order to printed page numbers when the sequence is reliable.

    @author Johnpaul Chukwu
    @Date 2026-12-20
    """

    numbers: tuple[int, ...]
    gaps: tuple[int, ...] | None

    @property
    def complete(self) -> bool:
        """Only a known sequence without gaps has complete pagination."""
        return self.gaps == ()

    @classmethod
    def from_labels(cls, labels: Sequence[str]) -> PDFPagination:
        """Require one unambiguous control per page and a consistent total."""
        numbers: list[int] = []
        total = 0
        for label in labels:
            matches = _PAGE_LABEL.findall(label)
            if len(matches) != 1:
                return cls((), None)
            number, count = map(int, matches[0])
            if not 1 <= number <= count <= APP_CONFIG.decode_pages:
                return cls((), None)
            if numbers and (number <= numbers[-1] or count != total):
                return cls((), None)
            numbers.append(number)
            total = count
        if not numbers:
            return cls((), None)
        missing = set(range(1, total + 1)).difference(numbers)
        return cls(tuple(numbers), tuple(sorted(missing)))

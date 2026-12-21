"""Score the right-hand amount column without joining or normalizing tokens."""

from collections.abc import Sequence
from dataclasses import dataclass

from stress_cases import AMOUNTS, FIRST_CENTER, ROW_HEIGHT


@dataclass
class AmountScore:
    """Keep first-pass accuracy separate from hypothetical replacements.

    @author Johnpaul Chukwu
    @Date 2026-12-19
    """

    exact: int = 0
    missing: int = 0
    ambiguous: int = 0
    extra: int = 0
    helpful: int = 0
    harmful: int = 0
    sign_errors: int = 0
    wrong: int = 0


def score_amounts(observations: Sequence[tuple[int, str, str | None]]) -> AmountScore:
    """Assign each observed center to one printed band before checking text."""
    bands: list[list[tuple[str, str | None]]] = [[] for _ in AMOUNTS]
    score = AmountScore()
    for center, original, retry in observations:
        index = (center - FIRST_CENTER + ROW_HEIGHT // 2) // ROW_HEIGHT
        if 0 <= index < len(bands):
            bands[index].append((original, retry))
        else:
            score.extra += 1
    for expected, readings in zip(AMOUNTS, bands, strict=True):
        if not readings:
            score.missing += 1
        elif len(readings) > 1:
            score.ambiguous += 1
            score.extra += len(readings) - 1
        else:
            original, retry = readings[0]
            if original == expected:
                score.exact += 1
                if retry is not None and retry != expected:
                    score.harmful += 1
            else:
                score.wrong += 1
                if original[:1] != expected[0]:
                    score.sign_errors += 1
                if retry == expected:
                    score.helpful += 1
    return score

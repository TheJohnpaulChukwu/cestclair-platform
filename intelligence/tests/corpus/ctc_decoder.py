"""Decode synthetic recognition paths with a zero-indexed blank."""

from collections.abc import Iterable, Sequence
from itertools import groupby


def decode_ctc(path: Iterable[int], alphabet: Sequence[str]) -> str:
    """Collapse adjacent labels before removing blanks so repeats survive."""
    characters = []
    for label, _ in groupby(path):
        if not 0 <= label <= len(alphabet):
            raise ValueError("unknown character label")
        if label:
            characters.append(alphabet[label - 1])
    return "".join(characters)

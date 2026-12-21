"""Group words and OCR lines in normalized page coordinates."""

from collections.abc import Iterator

from intelligence.extraction.domain.region_evidence import Box, RegionEvidence

type Line = tuple[RegionEvidence, ...]


def baselines(regions: Line) -> Iterator[Line]:
    """Anchor to the first token so small offsets cannot chain adjacent rows."""
    group: list[RegionEvidence] = []
    anchor = height = 0
    for region in sorted(regions, key=lambda item: item.reading.box[1]):
        _, top, _, bottom = region.reading.box
        if group and 2 * (top - anchor) > height:
            yield tuple(sorted(group, key=left))
            group = []
        if not group:
            anchor, height = top, bottom - top
        group.append(region)
    if group:
        yield tuple(sorted(group, key=left))


def left(region: RegionEvidence) -> int:
    """Return the displayed left edge."""
    return region.reading.box[0]


def bounds(boxes: list[Box]) -> Box:
    """Include continuation lines in the row locator."""
    return (
        min(b[0] for b in boxes),
        min(b[1] for b in boxes),
        max(b[2] for b in boxes),
        max(b[3] for b in boxes),
    )

"""Exercise private staging with invented keys and byte limits."""

import os
from pathlib import Path

import pytest

from intelligence.extraction.infrastructure.local_source_store import LocalSourceStore
from intelligence.messaging.extraction_frame_codec import encode_frame
from intelligence.messaging.job_claim import JobClaim

IDS = {"job": "a" * 32, "source": "b" * 32, "attempt": "c" * 32}
KEY = "d" * 32
FRAME = encode_frame(
    {"version": 1, **IDS, "type": "job", "storageKey": KEY, "format": "png"}, IDS, "job"
)
JOB = JobClaim(
    IDS,
    FRAME,
    4102444800000,
    100,
    "fixture_diner_one",
    14,
    "99c263cb82b8b81076fd059d80d471e8e28feb6468f39d904c8b5c1d718b77b0",
)


def test_read_only_and_bounded(tmp_path: Path) -> None:
    """Accept exactly the intake limit and refuse a larger file before decoding."""
    source = tmp_path / KEY
    store = LocalSourceStore(tmp_path)
    with source.open("wb") as output:
        output.truncate(12 * 1024 * 1024)
    with store.open_source(JOB) as stream:
        if stream.writable() or len(stream.read()) != 12 * 1024 * 1024:
            pytest.fail("expected read-only, complete source")
    if not stream.closed:
        pytest.fail("leaked source")
    with source.open("ab") as output:
        output.write(b"x")
    with pytest.raises(ValueError), store.open_source(JOB):
        pytest.fail("oversized source opened")


@pytest.mark.parametrize(
    "kind",
    [
        "symlink",
        "hardlink",
        "fifo",
        "directory",
        "empty",
        "mismatch",
        "shared",
        "linked-root",
    ],
)
def test_refuse_unsafe_source(tmp_path: Path, kind: str) -> None:
    """No blocking on special files, directory aliases or reading sibling links."""
    sibling = tmp_path / "sibling"
    sibling.write_bytes(b"private")
    root = tmp_path / "owner"
    root.mkdir(mode=0o700)
    source = root / KEY
    claim = JOB
    if kind == "symlink":
        source.symlink_to(sibling)
    elif kind == "hardlink":
        os.link(sibling, source)
    elif kind == "fifo":
        os.mkfifo(source)
    elif kind == "directory":
        source.mkdir()
    elif kind == "empty":
        source.touch()
    else:
        source.write_bytes(b"ok")
        if kind == "shared":
            root.chmod(0o755)
        elif kind == "linked-root":
            alias = tmp_path / "alias"
            alias.symlink_to(root)
            root = alias
        else:
            claim = JOB._replace(identity={**IDS, "job": "e" * 32})
    with (
        pytest.raises((ValueError, OSError)),
        LocalSourceStore(root).open_source(claim),
    ):
        pytest.fail("unsafe source opened")

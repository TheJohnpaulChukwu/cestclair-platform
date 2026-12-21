"""Claim contract."""

from collections.abc import Mapping
from typing import NamedTuple


class JobClaim(NamedTuple):
    """Trusted delivery metadata and a bounded untrusted job frame.

    @author Johnpaul Chukwu
    @Date 2026-12-17
    """

    identity: Mapping[str, str]
    frame: bytes
    deadline_ms: int
    heartbeat_ms: int
    receipt_owner: str
    expected_bytes: int
    fingerprint: str

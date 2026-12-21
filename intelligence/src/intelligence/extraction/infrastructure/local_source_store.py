"""Read only the final opaque key under a configured private owner directory."""

import os
import stat
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import BinaryIO

from intelligence.config.app_config import APP_CONFIG
from intelligence.messaging.extraction_frame_codec import parse_frame
from intelligence.messaging.job_claim import JobClaim


class LocalSourceStore:
    """Use a trusted owner directory, never a path from the queue.

    @author Johnpaul Chukwu
    @Date 2026-12-17
    """

    def __init__(self, directory: Path) -> None:
        """Require a canonical directory beneath trusted storage ancestors."""
        if directory.resolve(strict=True) != directory:
            raise ValueError("invalid staging directory")
        self._directory = directory

    @contextmanager
    def open_source(self, claim: JobClaim) -> Iterator[BinaryIO]:
        """Pin the directory while opening the validated 32-hex key."""
        job = parse_frame(claim.frame, claim.identity, "job")
        root = os.open(self._directory, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            if os.fstat(root).st_mode & 0o077:
                raise ValueError("invalid staging permissions")
            # A substituted FIFO must never block the worker's heartbeat.
            fd = os.open(
                str(job["storageKey"]),
                os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK,
                dir_fd=root,
            )
        finally:
            os.close(root)
        with os.fdopen(fd, "rb") as source:
            info = os.fstat(fd)
            if (
                not stat.S_ISREG(info.st_mode)
                or info.st_nlink != 1
                or not 0 < info.st_size <= APP_CONFIG.source_bytes
            ):
                raise ValueError("invalid staged source")
            yield source

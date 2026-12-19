"""Explicit offline Linux container checks. Run only with the reviewed local image."""

import asyncio
import os
import shlex
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from intelligence.extraction.application.isolated_decoder import IsolatedDecoder
from intelligence.extraction.infrastructure.decoder_process import (
    exchange_decoder_bytes,
)
from intelligence.extraction.infrastructure.local_source_store import LocalSourceStore
from intelligence.extraction.infrastructure.podman_decoder import PodmanDecoder
from intelligence.messaging.extraction_frame_codec import parse_frame
from tests.extraction.test_source_store import IDS, JOB, KEY

IMAGE = "ad4f11f7c85f87c0a6d6c0fe492ad53f9cdcff6e8c88b881360c70eff701c67b"


def probe(script: str) -> PodmanDecoder:
    """Use only fixed synthetic test programs and a pre-existing BusyBox image."""
    return PodmanDecoder(IMAGE, ("/bin/sh", "-ec", script))


class PodmanTests(unittest.IsolatedAsyncioTestCase):
    """Require observable controls inside the actual container.

    @author Johnpaul Chukwu
    @Date 2026-12-17
    """

    async def test_isolation(self) -> None:
        """Prove the assigned bytes cross while host files and credentials do not."""
        with (
            tempfile.TemporaryDirectory() as folder,
            patch.dict(os.environ, {"PGPASSWORD": "synthetic"}),
        ):
            root = Path(folder).resolve()
            (root / KEY).write_bytes(b"only this file")
            sibling = root / "sibling"
            sibling.write_bytes(b"unassigned")
            checks = {
                "input": '[ "$(cat)" = "only this file" ]',
                "sibling": f"[ ! -r {shlex.quote(str(sibling))} ]",
                "secrets": "[ ! -r /run/secrets/rhsm ]",
                "credentials": '[ -z "$PGPASSWORD" ]',
                "uid": '[ "$(id -u)" = 65534 ]',
                "readonly": "! touch /tmp/synthetic",
                "network": '[ "$(ls /sys/class/net)" = lo ]',
                "routes": '[ "$(wc -l </proc/net/route)" -eq 1 ]',
                "capabilities": "grep -q '^CapEff:.*0000000000000000' /proc/self/status",
                "privileges": "grep -q '^NoNewPrivs:.*1' /proc/self/status",
                "memory": '[ "$(cat /sys/fs/cgroup/memory.max)" = 536870912 ]',
                "swap": '[ "$(cat /sys/fs/cgroup/memory.swap.max)" = 0 ]',
                "cpu": '[ "$(cat /sys/fs/cgroup/cpu.max)" = "100000 100000" ]',
                "processes": '[ "$(cat /sys/fs/cgroup/pids.max)" = 8 ]',
            }
            script = "\n".join(
                f"{check} || echo {name}" for name, check in checks.items()
            )
            self.assertEqual(await probe(script)(b"only this file"), b"")
            decode = IsolatedDecoder(
                LocalSourceStore(root),
                probe("""[ "$(cat)" = "only this file" ]
printf '%s' '{"type":"error","code":"no_rows"}'"""),
            )
            self.assertEqual(
                parse_frame(await decode(JOB), IDS, "reply")["code"], "no_rows"
            )

    async def test_memory(self) -> None:
        """The cgroup charges process overhead as well as the requested allocation."""
        for size, expected in (
            (64_000_000, b"ok"),
            (134_217_728, b"ok"),
            (134_217_729, b"ok"),
            (536_870_912, b"137"),
            (536_870_913, b"137"),
        ):
            script = f'dd if=/dev/zero of=/dev/null bs={size} count=1 && printf ok || printf "%s" "$?"'
            self.assertEqual(await probe(script)(b""), expected)
        self.assertEqual(await probe("cat")(b"next"), b"next")

    async def test_recovery(self) -> None:
        """Verify actual timeout, overflow, cleanup and subsequent work."""

        async def containers() -> bytes:
            return await exchange_decoder_bytes(
                [
                    "podman",
                    "ps",
                    "-a",
                    "--filter",
                    "name=cc-decode-",
                    "--format",
                    "{{.ID}}",
                ],
                b"",
            )

        before = await containers()
        # Wall time includes launch. A full eight seconds of sleep is already late.
        for seconds in (8, 9):
            with self.assertRaises(TimeoutError):
                await probe(f"sleep {seconds}")(b"")
        with self.assertRaises(ValueError):
            await probe("head -c 1048577 /dev/zero")(b"")
        self.assertEqual(await probe("cat")(b"x" * 1048576), b"x" * 1048576)
        for _ in range(20):
            if await containers() == before:
                return
            await asyncio.sleep(0.1)
        self.fail("unexpected decoder residue")

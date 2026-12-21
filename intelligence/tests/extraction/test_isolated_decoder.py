"""Verify manager binding, timeouts, admission and safe rejection."""

import asyncio
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from intelligence.extraction.application.isolated_decoder import IsolatedDecoder
from intelligence.extraction.infrastructure.local_source_store import LocalSourceStore
from intelligence.extraction.infrastructure.podman_decoder import PodmanDecoder
from intelligence.messaging.extraction_frame_codec import parse_frame
from tests.extraction.test_source_store import IDS, JOB, KEY

PAYLOAD = b'{"type":"error","code":"encrypted"}'
IMAGE = "a" * 64


class IsolationTests(unittest.IsolatedAsyncioTestCase):
    """Use a fake CLI while exercising the application and command policy.

    @author Johnpaul Chukwu
    @Date 2026-12-17
    """

    def setUp(self) -> None:
        """Use synthetic storage and intercept only the process boundary."""
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name).resolve()
        self.source = root / KEY
        self.source.write_bytes(b"only this file")
        self.cli = AsyncMock(return_value=PAYLOAD)
        target = "intelligence.extraction.infrastructure.podman_decoder.exchange_decoder_bytes"
        self.enterContext(patch(target, self.cli))
        self.decode = IsolatedDecoder(LocalSourceStore(root), PodmanDecoder(IMAGE))

    async def test_only_source(self) -> None:
        """The trusted manager adds identity after decoding."""
        response = parse_frame(await self.decode(JOB), IDS, "reply")
        self.assertEqual(response["code"], "encrypted")
        command, data = self.cli.await_args_list[0].args
        self.assertEqual(data, b"only this file")
        self.assertEqual(command[-1], IMAGE)
        self.assertNotIn(KEY, " ".join(command))
        for option in (
            "--pull=never",
            "--network=none",
            "--memory=536870912",
            "--memory-swap=536870912",
            "--read-only",
            "--log-driver=none",
            "--cap-drop=all",
            "--unsetenv-all",
        ):
            self.assertIn(option, command)
        with self.assertRaises(ValueError):
            PodmanDecoder("latest")

    async def test_invalid(self) -> None:
        """An untrusted decoder cannot supply identity, metadata or a second frame."""
        for raw in (
            b"",
            b"[]",
            PAYLOAD + PAYLOAD,
            b'{"job":"other","type":"error","code":"encrypted"}',
        ):
            self.cli.return_value = raw
            with self.assertRaises(ValueError):
                await self.decode(JOB)

    async def test_timeout(self) -> None:
        """A timeout releases the slot and forces removal of only our attempt."""
        self.cli.side_effect = [TimeoutError(), b"", PAYLOAD]
        with self.assertRaises(TimeoutError):
            await self.decode(JOB)
        run, cleanup = self.cli.await_args_list
        self.assertIn(cleanup.args[0][-1], run.args[0])
        self.assertIn("rm", cleanup.args[0])
        await self.decode(JOB)

    async def test_one_at_a_time(self) -> None:
        """A second simultaneous call cannot start a second container."""
        started = asyncio.Event()

        async def stall(command: list[str], data: bytes) -> bytes:
            started.set()
            await asyncio.Event().wait()
            return b""

        self.cli.side_effect = stall
        pending = asyncio.create_task(self.decode(JOB))
        async with asyncio.timeout(2):
            await started.wait()
            with self.assertRaises(OSError):
                await self.decode(JOB)
            self.cli.side_effect = None
            pending.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await pending
        await self.decode(JOB)

    async def test_failed_cleanup(self) -> None:
        """Do not accept a second job when removal of the first is uncertain."""
        self.cli.side_effect = [TimeoutError(), OSError("private diagnostics")]
        with self.assertRaisesRegex(RuntimeError, "decoder cleanup uncertain"):
            await self.decode(JOB)

    async def test_recheck_each_snapshot(self) -> None:
        """Never pass changed bytes on the first attempt or after interruption."""
        for data in (b"", b"only that file", b"only this", b"only this file!"):
            self.source.write_bytes(data)
            with self.assertRaises(OSError):
                await self.decode(JOB)
            self.cli.assert_not_awaited()
        self.source.write_bytes(b"only this file")
        for bad in (
            JOB._replace(receipt_owner="foreign"),
            JOB._replace(expected_bytes=0),
            JOB._replace(expected_bytes=15),
        ):
            with self.assertRaises(OSError):
                await self.decode(bad)
        self.cli.assert_not_awaited()
        await self.decode(JOB)
        self.assertEqual(self.cli.await_args_list[0].args[1], b"only this file")

"""Run a real local pipe with harmless Python stand-ins for the runtime CLI."""

import asyncio
import sys
import unittest

from intelligence.extraction.infrastructure.decoder_process import (
    exchange_decoder_bytes,
)


class ProcessTests(unittest.IsolatedAsyncioTestCase):
    """Bound both directions even when the other end stops cooperating.

    @author Johnpaul Chukwu
    @Date 2026-12-17
    """

    async def test_boundary(self) -> None:
        """Send the exact limit and reject the next output byte."""
        command = [
            sys.executable,
            "-I",
            "-c",
            "import sys; sys.stdout.buffer.write(sys.stdin.buffer.read())",
        ]
        data = b"x" * 1048576
        self.assertEqual(await exchange_decoder_bytes(command, data), data)
        with self.assertRaises(ValueError):
            await exchange_decoder_bytes(command, data + b"x")

    async def test_ignore_input(self) -> None:
        """An endless writer cannot block a full input pipe or leak diagnostics."""
        with self.assertRaises(ValueError):
            async with asyncio.timeout(3):
                await exchange_decoder_bytes(
                    [sys.executable, "-I", "-c", "while True: print('x'*65536)"],
                    b"x" * 2000000,
                )

    async def test_failure(self) -> None:
        """Never accept a partial reply from a crashed child."""
        with self.assertRaisesRegex(OSError, "decoder failed"):
            await exchange_decoder_bytes(
                [sys.executable, "-I", "-c", "print('partial');exit(1)"], b""
            )

    async def test_timeout(self) -> None:
        """Reap a process that never reads stdin and accept subsequent work."""
        with self.assertRaises(TimeoutError):
            async with asyncio.timeout(0.1):
                await exchange_decoder_bytes(
                    [sys.executable, "-I", "-c", "import time;time.sleep(30)"],
                    b"x" * 2000000,
                )
        self.assertEqual(
            await exchange_decoder_bytes([sys.executable, "-I", "-c", "print(1)"], b""),
            b"1\n",
        )

    async def test_incomplete_input(self) -> None:
        """A zero exit cannot rescue a reply after a detected broken input pipe."""
        with self.assertRaises(OSError):
            await exchange_decoder_bytes(
                [sys.executable, "-I", "-c", "import os;os.close(0);print('result')"],
                b"x" * 2000000,
            )

"""Exchange bounded bytes with the trusted container CLI, never a shell."""

import asyncio
from contextlib import suppress

from intelligence.messaging.extraction_frame_codec import MAX_FRAME_BYTES


async def _send(pipe: asyncio.StreamWriter, source: bytes) -> None:
    """Allow an early decoder rejection without masking its exit status."""
    with suppress(BrokenPipeError, ConnectionResetError):
        pipe.write(source)
        await pipe.drain()
        pipe.close()
        await pipe.wait_closed()


async def exchange_decoder_bytes(command: list[str], source: bytes) -> bytes:
    """Read concurrently so a child writing before it reads cannot deadlock us."""
    process = await asyncio.create_subprocess_exec(
        *command,
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL,
    )
    output = process.stdout
    if process.stdin is None or output is None:
        raise RuntimeError("missing decoder pipes")
    sender = asyncio.create_task(_send(process.stdin, source))
    try:
        try:
            await output.readexactly(MAX_FRAME_BYTES + 1)
        except asyncio.IncompleteReadError as end:
            if await process.wait() != 0:
                raise OSError("decoder failed") from None
            await sender
            return end.partial
        raise ValueError("oversized reply")
    finally:
        sender.cancel()
        if process.returncode is None:
            with suppress(ProcessLookupError):
                process.kill()
            # A paused pipe can prevent wait() from completing until drained.
            while await output.read(65536):
                pass
            await process.wait()
        await asyncio.gather(sender, return_exceptions=True)

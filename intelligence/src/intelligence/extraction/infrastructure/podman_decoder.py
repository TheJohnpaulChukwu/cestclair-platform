"""Opt-in rootless Podman adapter for offline synthetic trials."""

import asyncio
import re
from uuid import uuid4

from intelligence.config.app_config import APP_CONFIG
from intelligence.extraction.infrastructure.decoder_process import (
    exchange_decoder_bytes,
)


class PodmanDecoder:
    """Launch one ephemeral container from a reviewed local image ID.

    @author Johnpaul Chukwu
    @Date 2026-12-17
    """

    def __init__(self, image_id: str, command: tuple[str, ...] = ()) -> None:
        """Only trusted composition code supplies the image and fixed arguments."""
        if not re.fullmatch("[0-9a-f]{64}", image_id):
            raise ValueError("full local image ID required")
        self._image = image_id
        self._command = command

    async def __call__(self, source: bytes) -> bytes:
        """Bound both client and container lifetimes, even if the client dies."""
        name = "cc-decode-" + uuid4().hex
        memory = APP_CONFIG.decoder_memory_bytes
        command = [
            "podman",
            "run",
            "--name",
            name,
            "--rm",
            "-i",
            "--pull=never",
            "--network=none",
            "--no-hosts",
            "--security-opt=mask=/run/secrets",
            "--stop-timeout=0",
            "--ipc=none",
            "--unsetenv-all",
            "--http-proxy=false",
            "--user=65534:65534",
            "--cap-drop=all",
            "--security-opt=no-new-privileges",
            "--read-only",
            "--read-only-tmpfs=false",
            "--image-volume=ignore",
            "--log-driver=none",
            "--cpus=1",
            f"--memory={memory}",
            f"--memory-swap={memory}",
            f"--pids-limit={APP_CONFIG.decoder_processes}",
            f"--timeout={APP_CONFIG.decoder_seconds}",
            self._image,
            *self._command,
        ]
        try:
            async with asyncio.timeout(APP_CONFIG.decoder_seconds):
                return await exchange_decoder_bytes(command, source)
        except (asyncio.CancelledError, OSError, ValueError):
            # Reaping the CLI alone does not stop a container in the Linux VM.
            await self._remove(name)
            raise

    @staticmethod
    async def _remove(name: str) -> None:
        """Stop this worker instead of retrying while isolation is uncertain."""
        try:
            async with asyncio.timeout(APP_CONFIG.cleanup_seconds):
                await exchange_decoder_bytes(
                    ["podman", "rm", "--force", "--ignore", name], b""
                )
        except (OSError, ValueError):
            raise RuntimeError("decoder cleanup uncertain") from None

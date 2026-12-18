"""Run a single cooperative manager per worker process."""

import asyncio
import logging
import signal
from collections.abc import Callable
from contextlib import AbstractAsyncContextManager, suppress

from intelligence.config.app_config import APP_CONFIG
from intelligence.messaging.manager import Manager

type OpenManager = Callable[[], AbstractAsyncContextManager[Manager]]


async def serve(
    open_manager: OpenManager,
    stop: asyncio.Event,
    *,
    idle: float = APP_CONFIG.poll_seconds,
) -> None:
    """Reuse a healthy connection. Back off on transport failure without replaying finish."""
    if idle <= 0:
        raise ValueError("positive poll interval required")
    delay = idle
    while not stop.is_set():
        try:
            async with open_manager() as manager:
                while not stop.is_set():
                    accepted = await manager.run_once()
                    delay = idle
                    if not accepted:
                        await _pause(stop, idle)
        except ConnectionError:
            logging.warning("Worker connection unavailable. Retrying.")
            await _pause(stop, delay)
            delay = min(delay * 2, APP_CONFIG.max_backoff_seconds)


async def _pause(stop: asyncio.Event, seconds: float) -> None:
    """Wake on shutdown even during reconnect backoff."""
    with suppress(TimeoutError):
        await asyncio.wait_for(stop.wait(), seconds)


async def supervise(
    open_manager: OpenManager, *, grace: float = APP_CONFIG.shutdown_grace_seconds
) -> None:
    """Own POSIX termination signals and drain the current cycle before cancellation."""
    loop = asyncio.get_running_loop()
    stop = asyncio.Event()
    worker = asyncio.create_task(serve(open_manager, stop))
    timeout: asyncio.TimerHandle | None = None

    def shutdown() -> None:
        nonlocal timeout
        if not stop.is_set():
            stop.set()
            timeout = loop.call_later(grace, worker.cancel)

    signals = (signal.SIGINT, signal.SIGTERM)
    try:
        for sig in signals:
            loop.add_signal_handler(sig, shutdown)
        await worker
    finally:
        for sig in signals:
            loop.remove_signal_handler(sig)
        if timeout:
            timeout.cancel()
        worker.cancel()
        await asyncio.gather(worker, return_exceptions=True)

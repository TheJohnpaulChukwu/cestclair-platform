"""Run a single cooperative manager per worker process."""

import asyncio
import logging
import signal
from collections.abc import Callable
from contextlib import AbstractAsyncContextManager, suppress

from intelligence.config.app_config import APP_CONFIG
from intelligence.messaging.job_manager import JobManager

type OpenJobManager = Callable[[], AbstractAsyncContextManager[JobManager]]


async def poll_for_jobs(
    open_job_manager: OpenJobManager,
    stop: asyncio.Event,
    *,
    idle_seconds: float = APP_CONFIG.poll_seconds,
) -> None:
    """Reuse a healthy connection. Back off on transport failure without replaying finish."""
    if idle_seconds <= 0:
        raise ValueError("positive poll interval required")
    backoff_seconds = idle_seconds
    while not stop.is_set():
        try:
            async with open_job_manager() as manager:
                while not stop.is_set():
                    accepted = await manager.process_next_job()
                    backoff_seconds = idle_seconds
                    if not accepted:
                        await _pause(stop, idle_seconds)
        except ConnectionError:
            logging.warning("Worker connection unavailable. Retrying.")
            await _pause(stop, backoff_seconds)
            backoff_seconds = min(backoff_seconds * 2, APP_CONFIG.max_backoff_seconds)


async def _pause(stop: asyncio.Event, seconds: float) -> None:
    """Wake on shutdown even during reconnect backoff."""
    with suppress(TimeoutError):
        await asyncio.wait_for(stop.wait(), seconds)


async def supervise_worker(
    open_job_manager: OpenJobManager,
    *,
    grace_seconds: float = APP_CONFIG.shutdown_grace_seconds,
) -> None:
    """Own POSIX termination signals and drain the current cycle before cancellation."""
    loop = asyncio.get_running_loop()
    stop = asyncio.Event()
    worker = asyncio.create_task(poll_for_jobs(open_job_manager, stop))
    timeout: asyncio.TimerHandle | None = None

    def shutdown() -> None:
        nonlocal timeout
        if not stop.is_set():
            stop.set()
            timeout = loop.call_later(grace_seconds, worker.cancel)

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

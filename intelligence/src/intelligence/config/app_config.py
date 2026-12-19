"""Non-secret worker settings. The queue supplies job-specific lease timing."""

from dataclasses import dataclass


@dataclass(frozen=True)
class AppConfig:
    """Keep worker runtime and dedicated database limits in one place.

    @author Johnpaul Chukwu
    @Date 2026-12-17
    """

    source_bytes: int = 12 * 1024 * 1024
    decoder_seconds: int = 8
    decoder_memory_bytes: int = 512 * 1024 * 1024
    decoder_processes: int = 8
    cleanup_seconds: int = 3
    decode_pages: int = 500
    decode_pixels: int = 16_000_000
    render_bytes: int = 64_000_000
    connect_seconds: int = 5
    statement_ms: int = 5000
    poll_seconds: float = 1
    max_backoff_seconds: float = 30
    shutdown_grace_seconds: float = 15


APP_CONFIG = AppConfig()

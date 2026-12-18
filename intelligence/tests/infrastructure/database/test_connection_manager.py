"""Check the lifetime of the dedicated queue connection."""

import unittest
from unittest.mock import AsyncMock, patch

import psycopg

from intelligence.config.app_config import APP_CONFIG
from intelligence.infrastructure.database.connection_manager import open_connection


class ConnectionTests(unittest.IsolatedAsyncioTestCase):
    """Cover safe driver options and cleanup on worker failure.

    @author Johnpaul Chukwu
    @Date 2026-12-17
    """

    async def test_close_on_error(self) -> None:
        """A failed operation must close the session and hide driver diagnostics."""
        connection = AsyncMock()
        with (
            patch.object(
                psycopg.AsyncConnection, "connect", return_value=connection
            ) as connect,
            self.assertRaisesRegex(ConnectionError, "^queue unavailable$"),
        ):
            async with open_connection("fixture") as session:
                self.assertIs(session, connection.__aenter__.return_value)
                raise psycopg.OperationalError("sensitive text")
        connection.__aexit__.assert_awaited_once()
        connect.assert_awaited_once_with(
            "fixture",
            autocommit=True,
            connect_timeout=5,
            options="-c statement_timeout=5000",
        )

    def test_defaults(self) -> None:
        """Keep the idle delay below the backoff cap."""
        self.assertGreater(APP_CONFIG.poll_seconds, 0)
        self.assertLess(APP_CONFIG.poll_seconds, APP_CONFIG.max_backoff_seconds)

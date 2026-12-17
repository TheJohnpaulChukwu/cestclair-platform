#!/bin/sh
set -eu
cd "$(dirname "$0")"
uv run --locked --no-build ruff format --check src tests
uv run --locked --no-build ruff check src tests
uv run --locked --no-build mypy
uv run --locked --no-build coverage run -m pytest
uv run --locked --no-build coverage report

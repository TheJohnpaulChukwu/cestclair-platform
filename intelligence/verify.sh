#!/bin/sh
set -eu
cd "$(dirname "$0")"
# The checkout itself may sit beneath an ignored evidence directory.
for root in src tests; do
  files=$(uv run --group pdf --locked --no-build ruff check --show-files --no-respect-gitignore "$root")
  test -n "$files" || { echo "No Python files discovered in $root" >&2; exit 1; }
done
uv run --group pdf --locked --no-build ruff format --check --no-respect-gitignore src tests
uv run --group pdf --locked --no-build ruff check --no-respect-gitignore src tests
uv run --group pdf --locked --no-build mypy
uv run --group pdf --locked --no-build coverage run -m pytest
uv run --group pdf --locked --no-build coverage report

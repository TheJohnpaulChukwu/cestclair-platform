#!/usr/bin/env bash
# Use only the signed PGDG index on the Ubuntu 24.04 runner. Keep package
# metadata and binaries job-local. No service installation or shared cluster.
set -euo pipefail
bin=/usr/lib/postgresql/17/bin
if [[ ! -x "$bin/initdb" ]]; then
  work=$(mktemp -d "${RUNNER_TEMP:?}/cc-pg-tools.XXXXXXXX")
  cd "$work"
  key=/usr/share/postgresql-common/pgdg/apt.postgresql.org.gpg
  test -r "$key"
  printf 'deb [signed-by=%s] https://apt.postgresql.org/pub/repos/apt noble-pgdg main\n' "$key" > pgdg.list
  mkdir -p lists/partial
  # Runner-wide update hooks must not clean or rebuild global caches.
  printf '%s\n' '#clear APT::Update::Post-Invoke;' '#clear APT::Update::Post-Invoke-Success;' > local.conf
  options=(
    -c "$work/local.conf"
    -o "Dir::Etc::sourcelist=$work/pgdg.list"
    -o Dir::Etc::sourceparts=-
    -o "Dir::State::lists=$work/lists"
    -o Dir::Cache::pkgcache=
    -o Dir::Cache::srcpkgcache=
    -o Acquire::Languages=none
    -o Acquire::Retries=2
  )
  apt-get "${options[@]}" update --error-on=any
  apt-get "${options[@]}" download postgresql-17 postgresql-client-17
  for package in ./*.deb; do
    dpkg-deb --extract "$package" tools
  done
  # Only expose the tested tools. Leave unrelated clients (psql, pg_dump)
  # paired with the runner's own libpq.
  mkdir bin
  for tool in initdb postgres pg_ctl createdb; do
    ln -s "$work/tools$bin/$tool" "bin/$tool"
  done
  bin="$work/bin"
fi
for tool in initdb postgres pg_ctl createdb; do
  "$bin/$tool" --version | grep -E 'PostgreSQL\) 17\.'
done
echo "$bin" >> "${GITHUB_PATH:?}"

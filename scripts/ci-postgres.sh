#!/usr/bin/env bash
# Install the test tools without starting a shared server.
set -euo pipefail
if [ ! -x /usr/lib/postgresql/17/bin/initdb ]; then
  sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
  echo 'create_main_cluster = false' | sudo tee -a /etc/postgresql-common/createcluster.conf
  sudo apt-get install -y --no-install-recommends postgresql-17 postgresql-client-17
fi
test -x /usr/lib/postgresql/17/bin/initdb
echo "/usr/lib/postgresql/17/bin" >> "$GITHUB_PATH"

#!/usr/bin/env bash
# Runs a project-local Postgres on port 5433 (data in backend/.pgdata), no sudo or Docker needed.
# Uses system PostGIS if installed (Arch: sudo pacman -S postgis). Otherwise, on PostgreSQL 18+,
# it loads PostGIS unpacked into backend/.postgis (see scripts/fetch-postgis.sh), no root needed.
set -euo pipefail

cd "$(dirname "$0")/.."
DATA=".pgdata"
PORT=5433
LOCAL_POSTGIS="$PWD/.postgis/root/usr"
OPTS="-p $PORT -k /tmp"

if [ ! -f "$(pg_config --sharedir)/extension/postgis.control" ] && [ -d "$LOCAL_POSTGIS" ]; then
  export LD_LIBRARY_PATH="$LOCAL_POSTGIS/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
  OPTS="$OPTS -c extension_control_path=$LOCAL_POSTGIS/share/postgresql:\\\$system"
  OPTS="$OPTS -c dynamic_library_path=$LOCAL_POSTGIS/lib/postgresql:\\\$libdir"
fi

case "${1:-start}" in
  start)
    if [ ! -d "$DATA" ]; then
      initdb -D "$DATA" -U afia --auth=trust >/dev/null
      echo "Created database cluster in $DATA"
    fi
    if pg_ctl -D "$DATA" status >/dev/null 2>&1; then
      echo "Postgres already running on port $PORT"
    else
      pg_ctl -D "$DATA" -l "$DATA/server.log" -o "$OPTS" start >/dev/null
      echo "Postgres started on port $PORT"
    fi
    psql -h /tmp -p "$PORT" -U afia -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='afiaenugu'" | grep -q 1 \
      || createdb -h /tmp -p "$PORT" -U afia afiaenugu
    ;;
  stop)
    pg_ctl -D "$DATA" stop
    ;;
  reset)
    pg_ctl -D "$DATA" stop >/dev/null 2>&1 || true
    rm -rf "$DATA"
    echo "Deleted $DATA. Run 'npm run db:start' to start fresh."
    ;;
  *)
    echo "Usage: $0 start|stop|reset" >&2
    exit 1
    ;;
esac

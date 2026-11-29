#!/data/data/com.termux/files/usr/bin/bash
# The `deadfest` command: day-to-day control of the Dead-Fest web server on the phone.
# The game's data and accounts live in the Android app's Firebase project; the phone serves the site.
set -euo pipefail
WEB="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/.." && pwd)"
PREFIX="${PREFIX:-/data/data/com.termux/files/usr}"
LOG="$PREFIX/var/log/sv/deadfest/current"
PORT="$(node "$WEB/termux/config-get.mjs" port 2>/dev/null || true)"; PORT="${PORT:-8787}"

case "${1:-help}" in
  start)   sv up deadfest && echo "Started." ;;
  stop)    sv down deadfest && echo "Stopped." ;;
  restart) sv restart deadfest && echo "Restarted." ;;
  status)
    sv status deadfest || true
    if curl -fsS -o /dev/null "http://127.0.0.1:$PORT/healthz"; then
      echo "The site is answering on port $PORT."
    else
      echo "The site is NOT answering on port $PORT. See: deadfest logs"
    fi ;;
  logs)    tail -n "${2:-60}" "$LOG" ;;
  address)
    echo "Open Dead-Fest at:"
    for a in $(ip -4 -o addr show 2>/dev/null | awk '{print $4}' | cut -d/ -f1 | grep -v '^127\.'); do
      echo "  http://$a:$PORT"
    done
    echo "  Remote friends (Tailscale): http://<this phone's Tailscale name or 100.x address>:$PORT" ;;
  backup)
    # A full copy of the shared Firebase data (the Android app's too), signed in as an admin.
    OUT="$HOME/storage/shared/DeadFest/backups/$(date +%Y-%m-%d_%H%M%S)"
    [ -d "$HOME/storage/shared" ] || OUT="$WEB/data/backups/$(date +%Y-%m-%d_%H%M%S)"
    read -r -p "Admin email: " EMAIL
    (cd "$WEB" && node tools/export-firestore.mjs --email "$EMAIL" --out "$OUT")
    echo "Saved in $OUT" ;;
  update)
    (cd "$WEB/.." && git pull --ff-only)
    sv restart deadfest && echo "Updated and restarted." ;;
  test)    (cd "$WEB" && node --test --test-concurrency=1 "test/*.test.js") ;;
  *)
    echo "deadfest start | stop | restart | status | logs [lines]"
    echo "deadfest address    where to open the site"
    echo "deadfest backup     save a copy of all the game data (needs an admin login)"
    echo "deadfest update     get the newest version and restart"
    echo "deadfest test       run the self-tests" ;;
esac

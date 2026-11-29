#!/data/data/com.termux/files/usr/bin/bash
# Dead-Fest web server: one-time setup on an Android phone in Termux.
#
#   bash ~/Dead-Fest/web/termux/install.sh
#
# Installs Node.js and Termux's service manager, makes the Dead-Fest web server start by itself
# (and after a reboot, with the Termux:Boot app), and adds the `deadfest` command. The game's data
# and accounts are the Android app's Firebase project; the phone only serves the site. Safe to run again.
set -euo pipefail

WEB="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PREFIX="${PREFIX:-/data/data/com.termux/files/usr}"
SVC="$PREFIX/var/service/deadfest"
say() { printf '\n\033[1;31m==>\033[0m %s\n' "$*"; }

say "Installing Node.js and the service manager (a few minutes the first time)"
pkg update -y
pkg install -y nodejs-lts termux-services curl iproute2 || pkg install -y nodejs termux-services curl iproute2
need_node() { node -e 'process.exit(Number(process.versions.node.split(".")[0])>=20?0:1)'; }
need_node || pkg install -y nodejs
need_node || { echo "Dead-Fest needs Node.js 20 or newer. Run: pkg install nodejs"; exit 1; }

say "Storage for game-data backups (allow it if Android asks)"
[ -d "$HOME/storage/shared" ] || termux-setup-storage || true
mkdir -p "$WEB/data"
[ -f "$WEB/data/config.json" ] || printf '{
  "port": 8787,
  "host": "0.0.0.0"
}
' > "$WEB/data/config.json"

say "Running the self-tests"
if (cd "$WEB" && node --test --test-concurrency=1 "test/*.test.js" > "$WEB/data/self-test.log" 2>&1); then
  echo "All tests passed."
else
  echo "Some tests failed: see $WEB/data/self-test.log"
fi

say "Making Dead-Fest a service (starts by itself, restarts if it ever stops)"
mkdir -p "$SVC/log" "$PREFIX/var/log/sv/deadfest"
printf '#!/data/data/com.termux/files/usr/bin/sh\nexec 2>&1\ncd "%s"\nexec node server/index.js\n' "$WEB" > "$SVC/run"
printf '#!/data/data/com.termux/files/usr/bin/sh\nexec svlogd -tt "%s/var/log/sv/deadfest"\n' "$PREFIX" > "$SVC/log/run"
chmod +x "$SVC/run" "$SVC/log/run"

say "Start after a reboot (needs the Termux:Boot app, opened once)"
mkdir -p "$HOME/.termux/boot"
cp "$WEB/termux/boot-start-deadfest" "$HOME/.termux/boot/start-deadfest"
chmod +x "$HOME/.termux/boot/start-deadfest"

say "Adding the deadfest command"
chmod +x "$WEB/termux/deadfest.sh"
ln -sf "$WEB/termux/deadfest.sh" "$PREFIX/bin/deadfest"

# Services need runsvdir, which Termux starts with each new session; make sure it runs now too.
if ! pgrep -f "runsvdir" >/dev/null 2>&1; then
  . "$PREFIX/etc/profile.d/start-services.sh" 2>/dev/null || true
  sleep 3
fi
sv-enable deadfest 2>/dev/null || true
sv up deadfest 2>/dev/null || true
termux-wake-lock 2>/dev/null || true
sleep 3

say "Done"
deadfest status || true
deadfest address || true
echo
echo "Survivors sign in with the same email and password as the Dead-Fest app."
echo "Everyday: deadfest status | deadfest logs | deadfest backup"
echo "Full guide: $WEB/HOSTING.md"

#!/usr/bin/env bash
# Install a local-only gateway. Run as root from the Locus repository.
set -euo pipefail
root=/var/lib/locus-jam
jam=${1:?JamScript checkout required}
test -s "$root/init.json"
test -s "$root/public/main.js"
getent passwd locus-jam >/dev/null || useradd --system --no-create-home --shell /usr/sbin/nologin locus-jam
install -d -m 700 "$root/server"
install -m 600 "$jam"/tools/jam-native/{cli,gateway,native_client,protocol}.py "$root/server/"
install -d -m 700 -o locus-jam -g locus-jam /var/lib/locus-jam-claims
install -m 600 native/faucet.py "$root/server/"
install -m 600 native/serve.py "$root/server/start.py"
install -m 644 native/locus-jam.service /etc/systemd/system/locus-jam.service
install -m 700 native/check-peers.sh "$root/server/"
install -m 600 native/validators.py native/health.py "$root/server/"
install -m 644 native/locus-jam-health.{service,timer} /etc/systemd/system/
systemctl daemon-reload
systemctl enable locus-jam.service
systemctl restart locus-jam.service
systemctl enable --now locus-jam-health.timer

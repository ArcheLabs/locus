#!/bin/bash
# Run once after browser acceptance on the staging copy. No traffic on the new
# instance until the last consistency check of the stopped source succeeds.
set -euo pipefail
cd "$(dirname "$0")"
R=/var/lib/locus-amm
S=/var/lib/private/locus-amm-state
drop=/etc/systemd/system/locus-devnode.service.d/market.conf
test ! -e "$drop"
test ! -e "$S"
test -s "$R/seeded.sqlite"
cmp "$R/deploy.json" /opt/locus-amm/deploy.json
cmp "$R/src/catalog.json" /opt/locus-devnode/catalog.json
check() {
    python3 -B check-pool-fork.py /var/lib/locus-devnode-state/dev.sqlite "$1" "$R/src/catalog.json"
}
check "$R/seeded.sqlite"
install -d -m700 "$S"
install -m600 "$R/seeded.sqlite" "$S/dev.sqlite"
systemctl stop locus-amm-stage
systemctl stop locus-devnode
if ! check "$S/dev.sqlite"; then
    systemctl start locus-devnode
    exit 1
fi
install -d -m755 "$(dirname "$drop")"
cat >"$drop" <<'UNIT'
[Service]
StateDirectory=
StateDirectory=locus-amm-state
WorkingDirectory=/opt/locus-amm
ExecStart=
ExecStart=/usr/bin/python3 -I -B /opt/locus-amm/devnode.py
UNIT
chmod 644 "$drop"
systemctl daemon-reload
systemctl start locus-devnode
curl -fsS --retry 8 --retry-connrefused http://127.0.0.1:17878/v1/health

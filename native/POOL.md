# Locus DOT/USDT pool upgrade

[简体中文](POOL.zh-CN.md)

## Stage the first pool

Use an independent host with an initialized [DevNode](DEVNODE.md) and fresh staging directories. The upgrade preserves assets, balances, nonces, receipts, and claims. The issuer adds 1,000 DOT and 5,000 USDT, receiving 1,000 LP. The pool uses constant-product pricing with a 0.3% fee and four decimal places in pool accounting.

```bash
set -euo pipefail
umask 077
L=$PWD
P=/var/lib/locus-devnode
R=/var/lib/locus-amm
export PYTHONPATH="$J/tools/jambda-probe:$J/tools/jam-native"
mkdir -m700 "$R"
cp "$P/faucet-id.json" "$R/"
node native/generate.mjs "$P/identity.json" "$R/src" --pool
cmp "$P/src/catalog.json" "$R/src/catalog.json"
jams native build "$R/src/service.ts" --profile dual-v1 --receipts --output "$R/art"
python3 -B native/fork-pool.py /var/lib/locus-devnode-state/dev.sqlite /var/lib/private/locus-amm-stage "$R/art" >"$R/deploy.json"
LOCUS_PREVIOUS_DEPLOYMENT="$P/deploy.json" node native/build.mjs "$R" "$J"
native/install-pool.sh "$J"
cd "$R"
node "$L/native/seed-pool.mjs" "$J" "$P/issuer"
systemctl stop locus-amm-stage
python3 - <<'PY'
import sqlite3
from pathlib import Path
assert not Path("seeded.sqlite").exists()
with sqlite3.connect("/var/lib/private/locus-amm-stage/dev.sqlite") as db, sqlite3.connect("seeded.sqlite") as target:
    db.backup(target)
PY
systemctl start locus-amm-stage
curl --retry 8 --retry-connrefused -fsS http://127.0.0.1:17879/v1/health
node "$L/native/market-negative.mjs" "$J"
LOCUS_TEST_FORK=1 node "$L/native/browser.mjs"
```

## Verify the active service

After staging and acceptance, activate only from the verified seeded snapshot. Activation scripts check the live source before switching. Retain the old database. Once new writes exist, reconcile them before rollback.

```bash
systemctl status locus-devnode --no-pager
curl -fsS https://locus-preview.minijam.xyz/v1/health
curl -fsS https://locus-preview.minijam.xyz/v1/transactions/37a2c471a5ee648403a794eb352580ff39accde729f891830f7586245a12768c
```

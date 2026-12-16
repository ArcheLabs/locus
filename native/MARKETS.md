# Locus DevNode markets

[简体中文](MARKETS.zh-CN.md)

This preview extends WALLETS.md. Service 2110541193 uses local confirmations only.
One issuer action at height 7 added 50,000 MINI, 25 AAPL, 40 NVDA and 20 TSLA
against 5,000 USDT each. These ratios are simulated. DOT/USDT keeps its original
issuer storage key and action names. New pools use the base asset ID and separate
position maps. Reserves and LP shares use four decimal places.

Open /liquidity for discovery and /liquidity?view=mine for positive positions.
The latter reports pro rata reserves rounded down. The detail view preserves
the source tab and /swap?pool=mini opens the matching pair.

## Reproduction on a fresh staging host

Use the toolchain and protected issuer from WALLETS.md. Set J to the JamScript
checkout and run from Locus. Never reuse the active state directory.

```sh
set -eu
M=/var/lib/locus-markets
W=/var/lib/locus-wallets
P=/var/lib/locus-devnode
S=/var/lib/private/locus-markets-stage
export PYTHONPATH=$J/tools/jambda-probe:$J/tools/jam-native
node native/generate.mjs "$P/identity.json" "$M/src" --markets
cmp "$M/src/catalog.json" "$W/src/catalog.json"
(cd "$J" && jams native build "$M/src/service.ts" --profile dual-v1 --receipts --browser-wallets --output "$M/art")
cp "$W/faucet-id.json" "$M/"
python3 -B native/fork-pool.py /var/lib/locus-wallets-state/dev.sqlite "$S" "$M/art" >"$M/deploy.json"
LOCUS_PREVIOUS_DEPLOYMENT=$W/deploy.json:/var/lib/locus-amm/deploy.json:$P/deploy.json node native/build.mjs "$M" "$J"
native/install-markets.sh "$J"
L=$PWD
(cd "$M" && node "$L/native/seed-pool.mjs" "$J" "$P/issuer" --markets)
systemctl stop locus-markets-stage
python3 -c 'import sqlite3,sys; sqlite3.connect(sys.argv[1]).backup(sqlite3.connect(sys.argv[2]))' "$S/dev.sqlite" "$M/seeded.sqlite"
systemctl start locus-markets-stage
(cd "$M" && node "$L/native/test-markets.mjs" "$J")
(cd "$M" && node "$L/native/market-browser.mjs")
python3 -B native/check-markets.py /var/lib/locus-wallets-state/dev.sqlite "$M/seeded.sqlite" "$M/src/catalog.json"
```

Browser tests require playwright-core and CHROMIUM. Only after acceptance and
cutover approval run native/activate-markets.sh once. This promotes the clean
backup, verifies the source again while stopped and retains the old database.
Reconcile any later writes before reverting the zz-markets.conf override.

## Evidence

In evidence/markets, browser.log and trades.log belong to the disposable fork.
public.log and public-pools.json record HTTPS checks after promotion.
The seedMarkets.json transaction was readable in Chromium over HTTPS at
/v1/transactions/{id} with status 200. A Python urllib request returned 403.

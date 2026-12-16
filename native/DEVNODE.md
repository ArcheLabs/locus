# Locus single-host DevNode

[简体中文](DEVNODE.zh-CN.md)

## Local access

The systemd unit `locus-devnode.service` serves the app, API, and faucet on server loopback port 17878. Use the exact loopback address after allowing the SSH tunnel. Commits are local. Inspect `wroteState` before relying on a receipt. Wallets and activity are isolated per origin. The faucet pays 100 DOT per address per 24 hours while funded.

```sh
ssh -N -L 127.0.0.1:17878:127.0.0.1:17878 SERVER
```

## New installation

Use Linux x86-64, systemd, Python 3.12 with aiohttp and cryptography 41+, and Node 24. Install locked dependencies in Locus, its web package and the JamScript client. Set `J` to the absolute JamScript checkout at the version pinned in the [project README](../README.md). Set `ENGINE` to an approved prebuilt Linux x86-64 probe if available. Otherwise build the probe from the pinned private source using the JamScript setup guide. Run only for a new deployment. Initialization issues six test assets and funds the faucet with 1,000 DOT. Keep the issuer and signed packets protected.

```bash
set -euo pipefail
umask 077
L=$PWD
P=/var/lib/locus-devnode
export PATH="$J/target/debug:$PATH"
export PYTHONPATH="$J/tools/jambda-probe:$J/tools/jam-native"
mkdir -m700 "$P"
cd "$J"
cargo build --locked -p jamscript-cli
(cd packages/client && npm run build)
if [ -z "${ENGINE:-}" ]; then tools/jambda-probe/run.sh --build-only; fi
ENGINE=${ENGINE:-$J/tools/jambda-probe/target/debug/probe}
export ENGINE
jams native keygen "$P/issuer" --kind ml-dsa-65 >"$P/identity.json"
jams native keygen "$P/faucet-key" --kind ed25519 >"$P/faucet-id.json"
node "$L/native/generate.mjs" "$P/identity.json" "$P/src"
jams native build "$P/src/service.ts" --profile dual-v1 --receipts --output "$P/art"
cd "$P"
node "$L/native/describe-devnode.mjs" "$J"
python3 -B "$L/native/preflight-devnode.py" "$ENGINE"
node "$L/native/build.mjs" "$P" "$J"
"$L/native/install-devnode.sh" "$J"
curl --retry 15 --retry-connrefused -fsS http://127.0.0.1:17878/v1/health
node "$L/native/init-devnode.mjs" "$J"
```

## Operations

Keep the installed program and deployment ABI matched to the state directory. Back up SQLite online or while the service is stopped. Idle height is normal for a single-host development node. The browser acceptance script changes balances and should run on a disposable instance. Replace `ID` with a transaction ID before querying.

```bash
systemctl is-enabled locus-devnode
systemctl status locus-devnode --no-pager
curl -fsS http://127.0.0.1:17878/v1/health
curl -fsS http://127.0.0.1:17878/v1/transactions/$ID
journalctl -u locus-devnode -n 30 --no-pager
```

## Isolated browser acceptance

Use `playwright-core` and set `CHROMIUM` to the browser executable. The verification script checks the initial transaction sequence. Use individual receipts to verify deployments with additional activity.

```bash
cd "$P"
node "$L/native/browser.mjs" >browser.log
python3 "$L/native/verify-devnode.py" browser.log >before.json
systemctl restart locus-devnode
curl --retry 15 --retry-connrefused -fsS http://127.0.0.1:17878/v1/health
python3 "$L/native/verify-devnode.py" browser.log >after.json
cmp before.json after.json
```

## HTTPS reverse proxy

Proxy to `http://127.0.0.1:17878/` and preserve the upstream host and port with `proxy_set_header Host $proxy_host;`. Preserve the browser Origin and set the allowed preview origin explicitly in a systemd drop-in. Reload systemd and restart the service after changing that configuration. Proxying the full site also exposes its application transactions and faucet.

```ini
[Service]
Environment=LOCUS_PREVIEW_ORIGIN=https://locus-preview.minijam.xyz
```

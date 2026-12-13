# Locus on Jamixir tiny

This standalone browser entry uses JamScript 903e06e, the Locus curated
catalog, amount utilities and Web components. It leaves the existing site
and its deployment descriptors untouched. Use disposable keys only. Browser
keys live in memory and are lost on refresh. The six assets have no real
value. Only the compiled issuer can initialize the catalog, once. No public
gateway, bridge, faucet or account recovery is included.

## Reproduce on a fresh, isolated network

Follow JamScript tools/jam-native/README.md for Rust, Python and Docker
dependencies. Build the jams CLI and packages/client SDK, install Locus
root and web dependencies using the project locks and use Node 24.
Run JamScript scripts/run-jamixir-tiny.sh in a separate terminal. Wait
for a nonzero finalized slot. Run these commands from Locus with permission
to enter the container network namespace. Set J to the absolute JamScript
checkout and CHROMIUM to a local Chromium executable.

```bash
set -eu
L=$PWD
export PATH="$J/target/debug:$PATH"
D=$(mktemp -d)
pid=$(docker inspect -f '{{.State.Pid}}' js-jam-tiny)
net() { nsenter -t "$pid" -n "$@"; }
cd "$J"
jams native keygen "$D/issuer" --kind ml-dsa-65 >"$D/identity.json"
node "$L/native/generate.mjs" "$D/identity.json" "$D/src"
jams native build "$D/src/service.ts" --profile dual-v1 --receipts --output "$D/art"
net jams native deploy "$D/art" >"$D/deploy.json"
sid=$(node -p "require('$D/deploy.json').service")
net jams native call "$D/art" "$sid" initialize --key "$D/issuer" >"$D/init.json"
node "$L/native/build.mjs" "$D" "$J"
npm install --prefix "$D" --no-save playwright-core@1.65.2
cp "$L/native/browser.mjs" "$D/"
cd "$D"
gateway() { nsenter -t "$pid" -n jams native gateway "$D/art" "$sid" --origin http://127.0.0.1:5173; }
gateway >gateway.log 2>&1 &
net python3 -m http.server 5173 --bind 127.0.0.1 --directory "$D/public" >web.log 2>&1 &
sleep 2
net node "$L/native/verify.mjs"
export CHROMIUM
net node browser.mjs >e2e.log 2>&1
net node "$L/native/verify.mjs" e2e.log
```

Serve only public/. Keep issuer outside the document root. The browser
test spends 100 DOT from the issuer. Run once per fresh deployment. If a
submission times out, inspect its packet ID and finalized balances before
retrying. Stop the gateway Python process and restart the same gateway
command, then repeat only the last read-only verification. This checks
the initialization and three transfers against finalized storage as well
as all six supplies. Stop the Web server and gateway before disposing of
the tiny network. Destroy the temporary keys after the test.

## Acceptance on 2026-12-13, 12:56–13:04 UTC+8

Jamixir 0.8.1 tiny, cargo-jam-build 0.2.0, Node 24.15.0, headless Chromium
158 and Playwright Core 1.65.2. No MiniJAM endpoint was used. Service
1238166488 was recovered from the original bootstrap work package after
the deploy process stopped. The account and code preimage matched at
finalized slot 10234183. See [deployment and first run](evidence/first.json).

The six assets were DOT, MINI, USDT, AAPL, NVDA and TSLA. Each run funded
a fresh ML-DSA-65 wallet with 100 DOT, sent 30 DOT to Ed25519, and returned
5 DOT. The first run lost its browser and gateway after submission of the
return. Its packet ID was recovered from the work report and verified via
finalized storage. Another funding attempt was refused with an unavailable
anchor. Balances were checked before starting again.

The complete second run passed both UI confirmation checks and CLI balance
assertions at slot 10234237. See [desktop](evidence/desktop.png) and
[mobile viewport](evidence/mobile.png) before their respective sends.
A controlled gateway restart preserved the initialization receipt and
all six transfer receipts. Both pairs held 75 and 25 DOT. All six supplies,
balances and nonces matched across slots 10234239 and 10234240.
See [restart evidence](evidence/restart.json). For repeated runs on one
chain, pass all successful run logs to verify.mjs in order.

Only the gateway was restarted during the persistence test. The disposable
network was then shut down. The records are historical test evidence.

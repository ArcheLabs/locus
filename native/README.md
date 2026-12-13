# Locus Jamixir development profile

This build uses the main Web entry, navigation, appearance, language settings,
asset and amount components. The build selects the Jamixir application module
in place of the legacy providers. Existing Vite builds retain AppKit, Matrix
and their network settings. The JAM profile supports six curated assets,
transfers and local history of outgoing transaction IDs. Swap, liquidity,
Matrix, bridging and a public faucet are outside this profile.

Use only development funds. The node identities are bundled tiny fixtures.
There is no public listener. From your workstation replace SERVER with your
SSH destination and keep the tunnel open.

```sh
ssh -N -L 127.0.0.1:17877:127.0.0.1:17877 SERVER
```

Open http://127.0.0.1:17877/ exactly. The gateway checks Host and Origin.
One wallet per browser origin is encrypted with PBKDF2-SHA256 (600000
iterations) and AES-GCM. Reload locks the wallet. Keep both password and
downloaded encrypted JSON. Import into a fresh browser profile. There is
no password recovery. This wallet format is separate from legacy PQC.
Activity records up to 30 locally submitted IDs per service, code and
address. The backup contains no activity history. Only signed packets
and public query data are sent to the gateway.

## New installation only

Use Ubuntu 24.04 x86_64, Docker, systemd, system Python 3.12 with aiohttp,
Node 24 and JamScript 3892911. Follow tools/jam-native/README.md in
JamScript for build prerequisites. Build the jams CLI and packages/client.
Install Locus root and web dependencies from their locks. Run with root
permissions and J set to the absolute JamScript checkout. Start at Locus
root. Do not repeat deployment on an existing network.

```bash
set -eu
umask 077
L=$PWD
P=/var/lib/locus-jam
export PATH="$J/target/debug:$PATH"
mkdir -m700 "$P"
mkdir "$P/db"
cd "$J"
JAMIXIR_HOME="$P" JAMIXIR_SPARSE_MEMORY=1 scripts/run-jamixir-tiny.sh
jams native keygen "$P/issuer" --kind ml-dsa-65 >"$P/identity.json"
node "$L/native/generate.mjs" "$P/identity.json" "$P/src"
jams native build "$P/src/service.ts" --profile dual-v1 --receipts --output "$P/art"
net() { nsenter -t "$(docker inspect -f '{{.State.Pid}}' locus-jam-dev)" -n "$@"; }
export PYTHONPATH="$J/tools/jam-native"
until net python3 -c 'from native_client import rpc;assert rpc("finalizedBlock")["slot"]'; do sleep 5; done
net jams native deploy "$P/art" >"$P/deploy.json"
sid=$(node -p "require('$P/deploy.json').service")
net jams native call "$P/art" "$sid" initialize --key "$P/issuer" >"$P/init.json"
cd "$L"
node native/build.mjs "$P" "$J"
native/install-server.sh "$J"
cd "$P"
node "$L/native/verify.mjs"
```

Never serve the work directory. The installed server preloads three public
files, enters the Docker network namespace and drops privileges before
handling requests. The node runs with network none. The gateway follows
namespace replacement via a pidfd and systemd restarts. Check the timer
logs for service mismatch, finality stalls above 180 seconds or less than
3 GiB free. These checks log failures locally without sending alerts.

## Verification and recovery

Run from P with the environment and net function above. For a new chain,
install playwright-core 1.65.2 outside the public directory and set
CHROMIUM to an absolute Chromium executable. Copy browser.mjs beside
its node_modules and run it from P with stdout captured in a fresh log.
It spends 100 DOT per run and creates disposable wallets. Pass every
successful log to verify.mjs to account for the entire supply. Never
resubmit on timeout without checking the packet, nonce and balances at
finalized state. A reported work package can expire before accumulation.

```bash
systemctl status locus-jam.service locus-jam-health.timer
journalctl -u locus-jam-health.service -n 10
curl -fsS http://127.0.0.1:17877/v1/service
node "$L/native/verify.mjs" dev.log funding-only.json
net python3 "$L/native/checkpoint.py"
```

For maintenance, pause writes, save checkpoint.py output to a new file,
stop the gateway and container, copy db/ consistently and protect the
issuer, runtime, artifacts and receipts separately. Start the same
container and gateway. Wait for progress, then pass the old checkpoint
file as the only argument to checkpoint.py. Verify receipts and balances
again. For recovery use a separate copy of the snapshot and stop the
original validators before starting their replacements. Never initialize
over an existing deployment.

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

## Persistent profile acceptance on 2026-12-13 UTC+8

[Finalized receipts and checkpoints](evidence/devnet/acceptance.json) ·
[Desktop](evidence/devnet/desktop.png) · [Mobile viewport](evidence/devnet/mobile.png)

Service 1372934985 was initialized at slot 10234404. The original tiny
defaults lost service state on restart. After enabling persistent storage,
a common RocksDB snapshot was used to reconcile divergent development
validators while stopped. The separate validator identities and per-node
SQL stores were retained. This is a local test procedure only.

Two funding attempts expired with unchanged issuer state. A later attempt
was reported failed before its anchor became visible, then finalized at
10234469. That disposable session had closed, leaving 100 DOT in its test
address. The packet was recovered from its work report. The client now
waits through transient anchor misses. Include funding-only.json in the
local verification command to account for this additional address.

Both wallet algorithms passed encrypted export, fresh-context import,
wrong-password rejection, lock and reload. The next pair received 100
DOT, sent 30 and returned 5, then reopened Activity and checked both
receipts. A lagging validator was resynchronized from the stopped local
node after saving the original databases. Slot 10234498 and its state
root were checked after restart. All six validators then reported the
same finalized hash at slot 10234500. Balances, nonces and the four
transfer receipts matched. The timer also checks all six isolated RPCs
for a common root and finality skew. Inspect journalctl after reboots.
This is an experimental development network. Forks and delayed finality
were observed under load. No public access or production uptime is implied.

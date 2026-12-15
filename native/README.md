# Locus Jamixir development profile

For the single-host Jambda profile, see [Locus DevNode](DEVNODE.md).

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

Use Ubuntu 24.04 x86_64, Docker, systemd, system Python 3.12 with aiohttp and cryptography 41+,
Node 24 and JamScript 724cb1a. Follow tools/jam-native/README.md in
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
jams native keygen "$P/faucet-key" --kind ed25519 >"$P/faucet-id.json"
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

## Local DOT faucet

Visit /faucet through the same tunnel. No wallet connection is needed.
POST /v1/faucet accepts only an address field with a native 0x00 or 0x05
address. Each successful claim pays 100 DOT per 24 hours. No arbitrary
asset or amount is accepted. A fresh installation starts with zero funds.
For the **first funding on a new chain only**, use the environment above.

```bash
cd "$P"
test ! -e faucet-fund.json
args=$(node -p 'JSON.stringify({to:require("./faucet-id.json").address,assetId:require("./src/catalog.json").assets.find(a=>a.key==="dot").assetId,amount:10000000000000})')
net jams native call art "$sid" transfer --key issuer --args "$args" >faucet-fund.json
```

Only the dedicated Ed25519 faucet key is loaded by the app. Keep the issuer
offline between funding operations. Back up faucet-key, faucet-id.json
and /var/lib/locus-jam-claims/claims.sqlite with the service stopped.
The SQLite ledger tracks the packet before relay. One outstanding packet
reserves the faucet nonce. A repeat request for that address after 180s
can only relay the identical signed bytes. A different nonce needs manual
reconciliation. Check /v1/transactions/{id} and finalized balances before
any recovery. Never delete pending rows to unblock the queue. On cooldown
the API returns HTTP 429 and retryAt in Unix seconds. The limit controls
addresses only. Do not expose this development faucet to public traffic.

GET /v1/health returns writable, the last verified checkpoint, selected
RPC index and excluded validators. Check writable before submitting. The
background observer verifies at least five of the six isolated validators
against one block and its state root within five finalized slots. A selected
node is pinned to the request and its async relay. A failed sample, sample
age of 90 seconds, regression or 180 seconds without progress pauses writes. The gateway also pauses new writes
on stalled or regressing finality. Read-only status remains available.
The health timer reports locally. No automatic rollback or DB copying runs.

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
node "$L/native/verify.mjs" dev.log funding-only.json --faucet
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


## Faucet acceptance on 2026-12-13 UTC+8

[Browser](evidence/faucet/faucet.png) · [Restored receipt](evidence/faucet/faucet-restored.png) · [Chain evidence](evidence/faucet/receipt.json)

The dedicated wallet received 1000 DOT at slot 10234809. A fresh PQC
recipient claimed 100 DOT at 10234841. The test reloaded the page during
submission. The gateway was restarted and the same packet and balances
were recovered. Repeating the address returned 429 before and after
restart. Sending an amount override or targeting the faucet returned 400.
The --faucet verification above checks this particular snapshot including
the initial 900/100 balance split. Subsequent real claims change it.
For a fresh browser run copy faucet-browser.mjs next to playwright-core
and pass a new public identity JSON as its argument. Run from the private
work directory with CHROMIUM set. This spends an additional 100 DOT.


### Extended run and recovery

The initial acceptance did not establish long-running stability. After
several hours the local validators diverged. The original gateway stopped
advancing at 10235088. An offline snapshot was retained before recovery.
All six nodes still returned the faucet receipt. Four had the same root
for the highest observed finalized checkpoint at 10236856. After restarting
from the stopped node holding that checkpoint, this historical root was
unavailable from node 0. Continuity at that specific block is unproven.
The original directories were kept outside the replacement database.

The recovered instance returned the same six transfer receipts and
portfolio rows at 10237697. [Recovery checks](evidence/faucet/recovery.json)
include the sampled heads and preserved service identity. Under CPU pressure
the six-node tiny network still exhibits slow block processing, forks and
intermittent read-only periods. The local timer reports these to journald.
If the gateway stays read-only, check the six RPCs with net python3
"$L/native/validators.py" and inspect docker logs --tail 50 locus-jam-dev.
Preserve each validator directory and the claim ledger. Do not reset
the chain, lower the quorum or automatically repay a pending claim.

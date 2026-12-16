# Locus browser wallet upgrade

[简体中文](WALLETS.zh-CN.md)

## Stage the wallet upgrade

Use an existing [DOT/USDT deployment](POOL.md) and the toolchain in the [DevNode guide](DEVNODE.md). Use fresh directories. The wallet upgrade preserves balances and liquidity and uses a new signing domain and code hash. The browser requests signatures at transaction time. Polkadot uses signRaw, EVM uses EIP-712, and Solana uses Wallet Standard message signing. Local creation and import use ML-DSA-65 only. The preview accepts raw EVM, SS58, and Solana recipient addresses on the send screen. The faucet uses the LocusID shown in the account dialog.

```bash
set -euo pipefail
umask 077
L=$PWD
W=/var/lib/locus-wallets
R=/var/lib/locus-amm
export PYTHONPATH="$J/tools/jambda-probe:$J/tools/jam-native"
mkdir -m700 "$W"
cp -r "$R/src" "$R/faucet-id.json" "$W/"
jams native build "$W/src/service.ts" --profile dual-v1 --receipts --browser-wallets --output "$W/art"
python3 -B native/fork-pool.py /var/lib/locus-amm-state/dev.sqlite /var/lib/private/locus-wallets-stage "$W/art" >"$W/deploy.json"
LOCUS_PREVIOUS_DEPLOYMENT="$R/deploy.json:/var/lib/locus-devnode/deploy.json" node native/build.mjs "$W" "$J"
native/install-wallets.sh "$J"
cd "$W"
node "$L/native/browser-signatures.mjs" "$J"
node "$L/native/external-browser.mjs" "$L" evm polkadot solana
LOCUS_TEST_FORK=1 node "$L/native/browser.mjs"
```

## Verify the active service

After isolated acceptance, activate using the verified snapshot. The browser smoke runs against a disposable fork and can change balances. Use the health endpoint to confirm the live service after the switch.

```bash
systemctl status locus-devnode
curl -fsS https://locus-preview.minijam.xyz/v1/health
```

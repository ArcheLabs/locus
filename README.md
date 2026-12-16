# Locus


[简体中文](README.zh-CN.md)
Send, swap, and provide liquidity for test assets on a JamScript DevNode.

[Open the DevNode preview](https://locus-preview.minijam.xyz/) · [JamScript](https://github.com/ArcheLabs/JamScript)

Locus uses a persistent, single-host JamScript DevNode with Jambda as its
execution engine. The preview runs on an independent development network.
Its transactions commit locally and return `confirmation: "local"` and
`finalized: false`. Check `wroteState` on the receipt to confirm a balance
or position changed.

## Try the preview

1. Connect an EVM, Polkadot, or Solana browser wallet, or create an ML-DSA-65
   wallet in Locus. Local wallets support encrypted backup and import.
2. Copy your **LocusID** from the account dialog. The
   [faucet](https://locus-preview.minijam.xyz/faucet) accepts that address and
   pays 100 DOT per address every 24 hours while funded.
3. [Send test assets](https://locus-preview.minijam.xyz/send) to a LocusID or
   an EVM, Polkadot SS58, or Solana address. Locus resolves external addresses
   to the receiving wallet's DevNode account.
4. Explore [all liquidity pools](https://locus-preview.minijam.xyz/liquidity)
   or open [My positions](https://locus-preview.minijam.xyz/liquidity?view=mine)
   to manage your liquidity. [Activity](https://locus-preview.minijam.xyz/activity)
   shows the status of transactions submitted from this browser.

The catalog includes DOT, MINI, USDT, AAPL, NVDA, and TSLA. Five
constant-product pools pair DOT, MINI, AAPL, NVDA, and TSLA with USDT.
All prices and balances are for development. Demo equities confer no
ownership, dividend, voting, or redemption rights.

## Develop the DevNode preview

Use **Node.js 24**, the Locus default branch, and
[JamScript `1802c7c`](https://github.com/ArcheLabs/JamScript/commit/1802c7c90720a6458bfead12456ec50cf1541777)
as the known-compatible baseline. The JamScript CLI and browser SDK are
built from the checkout. The DevNode deployment guide covers the Linux
toolchain, Jambda, and initialization of the base service.

```bash
git clone https://github.com/ArcheLabs/locus.git
git clone https://github.com/ArcheLabs/JamScript.git
git -C JamScript checkout --detach 1802c7c90720a6458bfead12456ec50cf1541777
cd locus
npm ci
npm --prefix web ci
npm --prefix ../JamScript/packages/client ci
npm --prefix ../JamScript/packages/client run build
```

- [Base DevNode installation and operations](native/DEVNODE.md)
- [Initial DOT/USDT pool](native/POOL.md),
  [browser-wallet upgrade](native/WALLETS.md), and
  [multi-pool preview](native/MARKETS.md). These guides describe successive
  upgrades to an existing DevNode.
- [DevNode health endpoint](https://locus-preview.minijam.xyz/v1/health)

The preview build uses `native/build.mjs` with a deployment directory
containing the generated catalog, ABI, and deployment descriptor. Its web
assets and application API are served together. The default local
application address is `http://127.0.0.1:17878/`.

## MiniJAM TestNet profile

`npm run dev` starts the separate Vite frontend on
[localhost:5173](http://localhost:5173). It defaults to the configured
MiniJAM Stage-1 TestNet and requires a reachable TestNet backend.
The DevNode preview is available at
[`locus-preview.minijam.xyz`](https://locus-preview.minijam.xyz/).

- [Frontend and network configuration](docs/frontend.md)
- [MiniJAM TestNet deployment](deploy/testnet/README.md)
- [Ownership and account authorization](docs/ownership.md)
- [Matrix recipient resolution](docs/matrix-recipient-resolution.md)
- [MiniJAM service development and release pins](docs/consumer-development.md)

## License

[Apache-2.0](LICENSE)

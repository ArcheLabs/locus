# Locus

[English](README.md) · [DevNode 预览](https://locus-preview.minijam.xyz/)

Locus 在单机 JamScript DevNode 上提供开发资产的发送、兑换和流动性管理。
本地钱包使用 ML-DSA-65，支持加密备份和导入。也可以连接 EVM、Polkadot
和 Solana 浏览器钱包。发送页接受 LocusID、EVM、SS58 和 Solana 地址。
[水龙头](https://locus-preview.minijam.xyz/faucet)有余额时，每个 LocusID
每 24 小时可领取 100 DOT。

资产包括 DOT、MINI、USDT、AAPL、NVDA、TSLA。除 USDT 外的五种资产各有
一个 USDT 流动性池。预览回执为本地提交，`finalized` 为 `false`。
以 `wroteState` 核对交易是否改变状态。浏览器活动页仅记录本设备提交的交易。

开发环境使用 Node.js 24。兼容的 JamScript 版本和依赖安装命令见
[英文 README](README.md)。部署步骤见[单机手册](native/DEVNODE.zh-CN.md)、
[首个流动性池](native/POOL.zh-CN.md)、[浏览器钱包](native/WALLETS.zh-CN.md)
及[多池手册](native/MARKETS.zh-CN.md)。`npm run dev` 启动旧 MiniJAM TestNet
配置的 Vite 前端。有关配置见[前端手册](docs/frontend.md)。

[Apache-2.0](LICENSE)

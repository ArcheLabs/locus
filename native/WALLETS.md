# Locus 浏览器钱包

本次升级沿用 DevNode 服务 2110541193、六种资产与 DOT/USDT 池。新版本使用新的签名域和 codeHash。连接时使用扩展已授权的账户，交易时才向钱包请求签名。连接不授予服务器会话或代签权限。复制账户页的 DevNode 地址用于转账和领取。外部原始地址只用于核对，切勿向预览站转入真实资产。

| 入口 | 账户来源 | 签名 |
|---|---|---|
| Polkadot | 浏览器扩展选择 SS58 账户 | signRaw，支持 sr25519、Ed25519 和 ECDSA |
| EVM | 浏览器注入的 EIP-1193 提供者 | eth_signTypedData_v4，EIP-712 |
| Solana | Wallet Standard | solana:signMessage，Ed25519 |
| 本地钱包 | 本机创建或导入加密 JSON | ML-DSA-65 或 Ed25519 |

外部钱包只保存标签页中的公开账户标识。刷新时重新检查扩展授权。账户被移除或断开后需要重新连接。本地钱包仍使用加密备份。Matrix 登录和 WalletConnect 扫码不在本次接入范围。

## 签名格式

在 dual-v1 上显式启用 browserWallets=native-v1。沿用现有 DevNode 地址生成规则。标签 0 为 Ed25519，3 为 EVM 的 20 字节地址，4 为 Polkadot AccountId32，5 为 ML-DSA-65。Solana 与拥有相同 Ed25519 公钥的本地钱包共享地址。每个包包含标签、公钥或地址、授权证明和原始调用体。

EVM 和 Polkadot 都对原有带域、服务号、标签、nonce、选择器、发送方和参数的原生消息计算 BLAKE2b-256 承诺。EVM 使用 JamScriptAction 的 EIP-712 格式，salt 为部署域。Polkadot 使用签名方案前缀和原始或 Bytes 包装的消息。Solana 直接签原生消息。PVM 从调用重建原文并核对发送方，客户端校验不能代替服务验签。钱包可能只显示哈希，签名前应在 Locus 确认收款人和金额。

## 部署复现

沿用 [DevNode 工具链](DEVNODE.md)。以下供已有交易池且尚未升级的独立主机复现，使用全新目录。先构建 JamScript CLI 和客户端。浏览器脚本需 playwright-core 和 CHROMIUM。测试只使用 17879 的隔离数据库。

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
node "$L/native/market-https.mjs" http://127.0.0.1:17879
```

仅在上述验收通过且已获授权时执行一次 `"$L/native/activate-wallets.sh"`。脚本停预览服务后从当前数据库重新制作副本，逐行比较余额、nonce、交易、限领记录和高度。保留旧库及旧程序，切换到 /opt/locus-wallets 和 /var/lib/private/locus-wallets-state。不要将隔离测试数据库用于预览。新版本产生交易后切勿直接回退至旧库。

```bash
systemctl status locus-devnode
curl -fsS https://locus-preview.minijam.xyz/v1/health
node "$L/native/market-https.mjs"
```

## 本次验收

2026-12-14 北京时间，升级前后高度 6，23 个键值、6 条交易记录和 1 条领取记录逐行一致。水龙头剩余 900 DOT。流动性池为 1,000 DOT 和 5,000 USDT。

[浏览器签名转账](evidence/wallets/browser.log) 在隔离副本使用模拟扩展接口与真实临时密钥。[签名正反例](evidence/wallets/proofs.log) 覆盖 EVM、Polkadot sr25519、Solana Ed25519。[公网检查](evidence/wallets/https.log) 只读取页面和状态。隔离测试交易不进入预览站历史。DevNode 使用本地提交，未经过 JAM 共识。

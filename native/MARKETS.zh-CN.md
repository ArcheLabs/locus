# Locus DevNode 多池部署

[English](MARKETS.md)

此升级在[浏览器钱包版](WALLETS.zh-CN.md)基础上新增 MINI、AAPL、NVDA、
TSLA 对 USDT 的四个池，并保留原 DOT/USDT 池。初始价格为模拟价格。
流动性页可查看全部池和当前钱包的仓位。

## 在独立主机复现

使用[单机 DevNode 工具链](DEVNODE.zh-CN.md)和已有的测试发行账户。
将 `J` 设为 JamScript 仓库的绝对路径。在 Locus 根目录执行，
使用专用的测试数据目录。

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

浏览器验收依赖 `playwright-core`，并用 `CHROMIUM` 指定浏览器。
验收后，只有获得切换授权才执行一次 `native/activate-markets.sh`。
该脚本会再次核对源状态，使用干净的注资备份并保留旧数据库。
回退前应核对已经写入的新交易。

[注资、交易与 HTTPS 验收记录](evidence/markets/)

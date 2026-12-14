# Locus DevNode 交易池预览
当前外部钱包版本已迁移至独立目录，详见 [浏览器钱包部署说明](WALLETS.md)。

2026-12-14，北京时间。服务 2110541193 的旧库位于 /var/lib/private/locus-devnode-state，旧程序位于 /opt/locus-devnode。旧库保留在高度 5。升级沿用服务号、六种资产、余额、nonce、历史回执和水龙头领取记录，使用独立签名域和新代码哈希。钱包地址保持一致。主服务仍为 locus-devnode.service，market.conf 将程序和数据分别切换到 /opt/locus-amm 和 /var/lib/private/locus-amm-state。旧安装脚本不再适用于交易池版本。

[注资回执](evidence/market/seed.json) 记录了高度 6 的 1,000 DOT 和 5,000 USDT 注资。初始 1,000 LP 归测试发行账户。DevNode 的 committed 为本地执行确认，finalized 为 false。开发网资产没有真实价值。

## 交易规则

- 目前只有 DOT/USDT 常数乘积池。兑换输入扣除 0.3% 后向下取整，完整输入留在池中。最低输出由签名前的报价确定。
- 池内以万分之一枚为单位，资产钱包保留原精度。添加按份额向上取整，移除向下取整。合约限制单侧储备和 LP 总量不超过 400,000 枚，不能销毁最后一份流动性。
- 首次连接可创建 ML-DSA-65 或 Ed25519 钱包，或导入本机版本加密 JSON。口令至少 12 位。标签页缓存使用不可导出的浏览器密钥加密。断开会清除标签页会话，设备上保留加密钱包。旧 MiniJAM Ownership 备份格式和第三方钱包无法直接用于此签名域。
- 浏览器交易记录来自同一来源和设备的交易 ID。旧回执按旧代码哈希核对。交易失败时先按交易 ID 检查状态及 wroteState，避免重复签名。

## 复现与维护

以下为本次单次迁移步骤。只可用于已有基础 DevNode 且交易池目录尚不存在的独立主机。依赖与环境变量见 [DevNode 手册](DEVNODE.md)。使用新目录，避免重跑发行或覆盖已有数据。

```bash
set -euo pipefail
umask 077
L=$PWD
P=/var/lib/locus-devnode
R=/var/lib/locus-amm
export PYTHONPATH="$J/tools/jambda-probe:$J/tools/jam-native"
mkdir -m700 "$R"
cp "$P/faucet-id.json" "$R/"
node native/generate.mjs "$P/identity.json" "$R/src" --pool
cmp "$P/src/catalog.json" "$R/src/catalog.json"
jams native build "$R/src/service.ts" --profile dual-v1 --receipts --output "$R/art"
python3 -B native/fork-pool.py /var/lib/locus-devnode-state/dev.sqlite /var/lib/private/locus-amm-stage "$R/art" >"$R/deploy.json"
LOCUS_PREVIOUS_DEPLOYMENT="$P/deploy.json" node native/build.mjs "$R" "$J"
native/install-pool.sh "$J"
cd "$R"
node "$L/native/seed-pool.mjs" "$J" "$P/issuer"
systemctl stop locus-amm-stage
python3 - <<'PY'
import sqlite3
from pathlib import Path
assert not Path("seeded.sqlite").exists()
with sqlite3.connect("/var/lib/private/locus-amm-stage/dev.sqlite") as db, sqlite3.connect("seeded.sqlite") as target:
    db.backup(target)
PY
systemctl start locus-amm-stage
curl --retry 8 --retry-connrefused -fsS http://127.0.0.1:17879/v1/health
node "$L/native/market-browser.mjs"
node "$L/native/market-negative.mjs" "$J"
LOCUS_TEST_FORK=1 node "$L/native/browser.mjs"
```

浏览器测试需要 playwright-core 和 CHROMIUM。检查全部通过后，在取得切换授权的前提下执行 `"$L/native/activate-pool.sh"`。脚本再次检查源库和注资快照，只切换至未包含验收交易的快照。若源库期间有新交易，需重新制作副本并核对交易。旧库不自动同步新交易。切换后禁止直接回滚到旧高度，以免丢失用户交易。

```bash
systemctl status locus-devnode --no-pager
curl -fsS https://locus-preview.minijam.xyz/v1/health
curl -fsS https://locus-preview.minijam.xyz/v1/transactions/37a2c471a5ee648403a794eb352580ff39accde729f891830f7586245a12768c
```

[隔离副本浏览器测试](evidence/market/browser.log) 和 [拒绝用例](evidence/market/negative.log) 中的交易 ID 仅在临时副本上可查询。验收账户未保存私钥。

在部署工作目录执行 `node "$L/native/market-https.mjs"`，可复查[公网浏览器结果](evidence/market/https.log)。

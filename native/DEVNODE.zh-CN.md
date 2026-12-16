# Locus 单机开发网络

[English](DEVNODE.md)
当前预览站使用[多流动性池版本](MARKETS.md)。下文保留初版部署与验收记录，当前数据目录、标签页会话和切换方式请参照交易池手册。

## 使用

服务名为 `locus-devnode.service`，仅监听服务器的 `127.0.0.1:17878`。Web、应用 API 和 DOT 水龙头共用此端口。没有裸节点 RPC。使用下列隧道后，浏览器访问 http://127.0.0.1:17878/ 或 http://127.0.0.1:17878/faucet 。请保持主机名和端口一致。

```sh
ssh -N -L 127.0.0.1:17878:127.0.0.1:17878 SERVER
```

DevNode 只提供本机持久提交。回执使用 committed、confirmation=local 和 finalized=false。请检查 wroteState 判断资产是否发生变动。浏览器在单独的源内保存加密钱包和历史交易 ID。刷新后需解锁，导出备份时保留密码。水龙头接受 ML-DSA-65 或 Ed25519 地址，每个地址每 24 小时可领取 100 DOT。所有资产仅供测试。

## 新部署

使用 Linux x86_64、systemd、Python 3.12、aiohttp、cryptography 41+、Node 24 和 [项目 README](../README.md) 中锁定的 JamScript 版本。按 JamScript 的 tools/jambda-probe/README.md 准备 Jambda、Rust 和 cargo-jam-build，设置 JAMBDA_DIR。准备 Locus 根目录与 web 的锁定依赖和 JamScript 客户端依赖。下列步骤使用 root，在两个干净源码目录执行。已有实例请直接查看运维命令。每次新部署生成独立发行人、服务编号和签名域。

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

初始化脚本保留原始签名包，重试使用相同交易 ID。第一笔调用发行六种资产，第二笔拨付 1,000 DOT 给水龙头。不要删除签名包或用新密钥重复发行。服务读取 systemd 提供的水龙头凭据。发行密钥留在受保护目录，运行进程无需访问。前端只开放固定静态文件及页面路由。

## 运维与验收

```bash
systemctl is-enabled locus-devnode
systemctl status locus-devnode --no-pager
curl -fsS http://127.0.0.1:17878/v1/health
curl -fsS http://127.0.0.1:17878/v1/transactions/$ID
journalctl -u locus-devnode -n 30 --no-pager
```

程序位于 /opt/locus-devnode，应用状态、交易和领取记录位于 /var/lib/locus-devnode-state/dev.sqlite。保护 /var/lib/locus-devnode 和状态目录。备份时使用 SQLite 在线备份或协调停服后复制完整目录。恢复时需匹配原密钥、部署描述、ABI 和代码哈希。切勿并行启动另一份相同数据的实例。此开发节点没有共识，空闲时高度保持不变，不能以此判断宕机。

在独立干净的验收环境运行浏览器测试。浏览器脚本依赖 playwright-core 和 CHROMIUM 指定的可执行文件。测试会创建两个临时钱包并实际领取和转账，结束后测试钱包不保留。只读核验脚本用于首次五笔提交的固定检查点。已有额外交易时请按交易 ID 核对。

```bash
cd "$P"
node "$L/native/browser.mjs" >browser.log
python3 "$L/native/verify-devnode.py" browser.log >before.json
systemctl restart locus-devnode
curl --retry 15 --retry-connrefused -fsS http://127.0.0.1:17878/v1/health
python3 "$L/native/verify-devnode.py" browser.log >after.json
cmp before.json after.json
```

## 2026-12-14 首次验收（北京时间）

JamScript `b2b3d31`，服务 `2110541193`，codeHash `0xb429356efe3259689f1ce58024b4eaa81ba181e53c4bc0af3738602271e56eda`。初次试编译缺少 receipts，部署前已启用该特性重新构建并通过预检。

[资产、余额和五笔回执](evidence/devnode/verified.json) 中 committedAt 为 Unix 秒。高度 1 初始化 DOT、MINI、USDT、AAPL、NVDA、TSLA。高度 2 从独立发行账户拨出 1,000 DOT。高度 3 浏览器领取 100 DOT。高度 4 和 5 分别转出 30 和回转 5 DOT。水龙头剩余 900 DOT，两个临时钱包分别保有 75 和 25 DOT，测试私钥未保留。

SQLite 在线备份通过完整性检查。仅重启 locus-devnode.service，重启前后高度均为 5，核验文件 SHA-256 均为 `28e9d4feb8eefde50e652e4a0e02377bc7358498d0d6fe0d17732fe47cad8ca4`。同地址重复领取返回 HTTP 429 和原领取交易 ID。此记录仅证明本地提交与恢复，finalized 为 false。

## HTTPS 预览代理

宝塔 Nginx 使用 `proxy_pass http://127.0.0.1:17878/;` 和 `proxy_set_header Host $proxy_host;`，保留上游端口。单独设置为 127.0.0.1 会触发 403。保留浏览器原始 Origin。通过 systemd 的 locus-devnode.service.d/preview-origin.conf 显式允许一个预览来源。

```ini
[Service]
Environment=LOCUS_PREVIEW_ORIGIN=https://locus-preview.minijam.xyz
```

修改后执行 `systemctl daemon-reload && systemctl restart locus-devnode`。代理整个站点时，交易和水龙头也会公开可达，Origin 校验不能替代访问控制。

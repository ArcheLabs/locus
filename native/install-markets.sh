#!/bin/bash
# Stage a fork. The original installation continues serving until cutover.
set -euo pipefail
cd "$(dirname "$0")"
R=/var/lib/locus-markets
T=/opt/locus-markets
J=${1:?JamScript root}
install -d -m755 "$T" "$T/art" "$T/public"
if test -e "$T/deploy.json"; then cmp "$T/deploy.json" "$R/deploy.json"; fi
install -m644 "$J"/tools/jam-native/{native_client,gateway,protocol}.py "$J/tools/jambda-probe/dev.py" devnode.py faucet.py "$T/"
install -m755 "${ENGINE:-$J/tools/jambda-probe/target/debug/probe}" "$T/probe"
install -m644 "$R"/art/{jam-native-service.jam,native.abi.json} "$T/art/"
install -m644 "$R"/{deploy.json,faucet-id.json,src/catalog.json} "$T/"
install -m644 "$R"/public/{index.html,main.js,main.css,minijam.ico} "$T/public/"
sed -e 's|/opt/locus-devnode|/opt/locus-markets|g' -e 's|StateDirectory=locus-devnode-state|StateDirectory=locus-markets-stage|g' -e '/^ExecStart/i Environment=LOCUS_PORT=17879' locus-devnode.service >/etc/systemd/system/locus-markets-stage.service
chmod 644 /etc/systemd/system/locus-markets-stage.service
systemctl daemon-reload
systemctl start locus-markets-stage
curl -fsS --retry 8 --retry-connrefused http://127.0.0.1:17879/v1/health

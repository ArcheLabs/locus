#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
J=${1:?JamScript root}
P=/var/lib/locus-devnode
R=/opt/locus-devnode
# Never initialize an existing service from another deployment.
if [[ -e $R/deploy.json ]]; then cmp "$P/deploy.json" "$R/deploy.json"; fi
install -d -m755 "$R" "$R/art" "$R/public"
install -m644 "$J"/tools/jam-native/{native_client,gateway,protocol}.py "$J/tools/jambda-probe/dev.py" devnode.py faucet.py "$R/"
install -m755 "${ENGINE:-$J/tools/jambda-probe/target/debug/probe}" "$R/probe"
install -m644 "$P"/art/{jam-native-service.jam,native.abi.json} "$R/art/"
install -m644 "$P"/{deploy.json,faucet-id.json,src/catalog.json} "$R/"
install -m644 "$P"/public/{index.html,main.js,main.css,minijam.ico} "$R/public/"
install -m644 locus-devnode.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable locus-devnode.service
systemctl restart locus-devnode.service

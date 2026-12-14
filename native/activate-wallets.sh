#!/bin/bash
# Stop only the preview, then fork the latest live database, never the test DB.
set -euo pipefail
cd "$(dirname "$0")"
W=/var/lib/locus-wallets
S=/var/lib/private/locus-wallets-state
source_db=/var/lib/locus-amm-state/dev.sqlite
drop=/etc/systemd/system/locus-devnode.service.d/wallets.conf
test ! -e "$drop" && test ! -e "$S" || exit 1
cmp "$W/deploy.json" /opt/locus-wallets/deploy.json
cmp "$W/src/catalog.json" /opt/locus-amm/catalog.json
cmp "$W/art/native.abi.json" /opt/locus-wallets/art/native.abi.json
cmp "$W/art/jam-native-service.jam" /opt/locus-wallets/art/jam-native-service.jam
systemctl stop locus-wallets-stage
systemctl stop locus-devnode
trap 'systemctl start locus-devnode' ERR
python3 -B fork-pool.py "$source_db" "$S" "$W/art" >"$W/activated.json"
cmp "$W/deploy.json" "$W/activated.json"
python3 - "$source_db" "$S/dev.sqlite" <<'PY'
import json,sqlite3,sys
db=sqlite3.connect("file:"+sys.argv[1]+"?mode=ro",uri=True)
db.execute("ATTACH DATABASE ? AS fork",("file:"+sys.argv[2]+"?mode=ro",))
def deployment(name):
    sid,abi,height=db.execute("SELECT sid,abi,height FROM "+name+".service").fetchone()
    return sid,json.loads(abi),height
sid,old,height=deployment("main")
next_sid,new,next_height=deployment("fork")
assert new.pop("browserWallets")=="native-v1"
for k in ["codeHash","domain"]:
    assert new.pop(k)!=old.pop(k)
assert (sid,old,height)==(next_sid,new,next_height)
for table in ("kv","jobs","claims"):
    for a,b in (("main","fork"),("fork","main")):
        assert not db.execute(f"SELECT rowid,* FROM {a}.{table} EXCEPT SELECT rowid,* FROM {b}.{table}").fetchone()
    print(table,db.execute("SELECT count(*) FROM main."+table).fetchone()[0])
print("Unchanged height",height)
PY
cat >"$drop" <<'UNIT'
[Service]
StateDirectory=
StateDirectory=locus-wallets-state
WorkingDirectory=/opt/locus-wallets
ExecStart=
ExecStart=/usr/bin/python3 -I -B /opt/locus-wallets/devnode.py
UNIT
chmod 644 "$drop"
systemctl daemon-reload
trap - ERR
systemctl start locus-devnode
curl -fsS --retry 8 --retry-connrefused http://127.0.0.1:17878/v1/health

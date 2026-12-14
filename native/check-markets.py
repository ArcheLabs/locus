"""Verify an inactive seeded fork against the original just before switching."""
import json
import sqlite3
import sys
from pathlib import Path
from native_client import decode_value

def load(path):
    db=sqlite3.connect(Path(path).resolve().as_uri()+"?mode=ro", uri=True)
    assert db.execute("PRAGMA integrity_check").fetchone()==("ok",)
    assert not db.execute("SELECT id FROM jobs WHERE receipt IS NULL").fetchone()
    sid,abi,height=db.execute("SELECT sid,abi,height FROM service").fetchone()
    return (sid,json.loads(abi),height,dict(db.execute("SELECT key,value FROM kv")),
            dict(db.execute("SELECT id,receipt FROM jobs")),dict(db.execute("SELECT id,recipient FROM claims")))

sid,old,h,original,history,claims=load(sys.argv[1])
service,abi,height,kv,jobs,current=load(sys.argv[2])
issuer=bytes.fromhex(json.loads(Path(sys.argv[3]).read_text())["issuer"][2:])
assert sid==service and h+1==height and claims==current and history.items()<=jobs.items()
tx,=jobs.keys()-history.keys()
receipt=json.loads(jobs[tx])
assert receipt["wroteState"] and receipt["signer"]=="0x"+issuer.hex() and receipt["height"]==height
assert receipt["codeHash"]==abi["codeHash"]!=old["codeHash"]
def key(name):
    return bytes(abi["storageTypes"][name]["prefix"])+issuer

def value(name,storage):
    return decode_value(abi["storageTypes"][name],storage[key(name)])

nonce=b"\0nonce/v1"+issuer
assert int.from_bytes(kv[nonce],"little")==int.from_bytes(original[nonce],"little")+1
assert {k for k in original if original[k]!=kv[k]}- {b"\0last-auth-gas/v1"}=={key("balances"),nonce}
catalog=json.loads(Path(sys.argv[3]).read_text())
expected={b"\0receipt/v1"+bytes.fromhex(tx)}
prior=value("balances",original)
prior["usdt"]-=20000*10**6
amounts=dict(mini=50000,aapl=25,nvda=40,tsla=20)
for a in catalog["assets"]:
    if a["key"] not in amounts: continue
    quantity=amounts.pop(a["key"])
    poolkey=bytes(abi["storageTypes"]["pools"]["prefix"])+bytes.fromhex(a["assetId"][2:])
    position="positions"+a["symbol"]
    expected.update([poolkey,key(position)])
    assert decode_value(abi["storageTypes"]["pools"],kv[poolkey])==dict(x=quantity*10000,y=50000000,supply=10000000)
    assert value(position,kv)==dict(shares=10000000)
    prior[a["key"]]-=quantity*10**a["decimals"]
assert not amounts and value("balances",kv)==prior
assert kv.keys()-original.keys()==expected
print("Verified",h,height,tx)

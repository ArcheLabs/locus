"""Read-only snapshot for the first clean DevNode browser acceptance run."""
import json
import sys
from pathlib import Path
from urllib.request import Request, urlopen


def read(path):
    return json.loads(Path(path).read_text())


descriptor = read("deploy.json")
catalog = read("src/catalog.json")
faucet = read("faucet-id.json")["address"]


def rpc(path, body=None):
    req = Request("http://127.0.0.1:17878/v1/" + path,
                  json.dumps(body).encode() if body else None, {"Content-Type": "application/json"})
    with urlopen(req, timeout=15) as response:
        value = json.load(response)
    assert all(value[k] == v for k, v in descriptor.items())
    return value


def word(text):
    return "0x" + text.encode().hex().ljust(64, "0")


assert rpc("health")["writable"]
assets = catalog["assets"]
ids = [asset["assetId"] for asset in assets]
metadata = rpc("query", dict(query="getAsset", addresses=ids))
assert len(metadata["rows"]) == len(assets) == 6
for row, asset in zip(metadata["rows"], assets, strict=True):
    assert row["address"] == asset["assetId"]
    assert row["value"] == dict(issuer=catalog["issuer"], name=word(asset["name"]),
                                symbol=word(asset["symbol"]), totalSupply=asset["totalSupply"],
                                decimals=str(asset["decimals"]))

events = [json.loads(line) for line in Path(sys.argv[1]).read_text().splitlines() if line.startswith("{")]
wallets, = [e for e in events if "a" in e]
claim, = [e["claim"] for e in events if "claim" in e]
addresses = [catalog["issuer"], faucet, wallets["a"], wallets["b"]]
balances = rpc("query", dict(query="getPortfolio", addresses=addresses))
rows = balances["rows"]
assert balances["height"] == metadata["height"] == 5
assert [row["nonce"] for row in rows] == ["2","1","1","1"]
assert [row["address"] for row in rows] == addresses
for asset in assets:
    amounts = [int(row["value"][asset["key"]]) for row in rows]
    assert sum(amounts) == int(asset["totalSupply"])
    assert amounts[1:] == ([n * 10**10 for n in (900,75,25)] if asset["key"] == "dot" else [0,0,0])

txs = [read("initialize.json")["id"], read("transfer.json")["id"], claim,
       *[e["id"] for e in events if "amount" in e]]
receipts = [rpc("transactions/" + key) for key in txs]
for height, (r, signer) in enumerate(zip(receipts, [addresses[0], *addresses], strict=True), 1):
    assert r["height"] == height and r["id"] == txs[height-1]
    assert r["state"] == "committed" and r["wroteState"] and r["signer"] == signer
print(json.dumps(dict(assets=metadata, balances=balances, receipts=receipts), indent=2, sort_keys=True))

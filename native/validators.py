"""Compare all six isolated validators at a common finalized checkpoint."""
import json
import sys
from urllib.request import Request, urlopen

def rpc(i,method,*params):
    req=Request(f"http://127.0.0.1:{19800+i}/rpc",json.dumps(dict(
        jsonrpc="2.0",id=1,method=method,params=params)).encode(),
        {"Content-Type":"application/json"})
    with urlopen(req,timeout=10) as response:
        return json.load(response)["result"]

heads=[rpc(i,"finalizedBlock") for i in range(6)]
reference=min(heads,key=lambda h:h["slot"])
print(json.dumps(heads),file=sys.stderr)
if not reference["slot"] or max(h["slot"] for h in heads)-reference["slot"]>5:
    raise SystemExit("Validator finality skew")
roots=[rpc(i,"stateRoot",reference["header_hash"]) for i in range(6)]
if not roots[0] or len(set(roots))!=1:
    raise SystemExit("No shared finalized checkpoint")
print(json.dumps(dict(heads=heads,reference=reference,root=roots[0])))

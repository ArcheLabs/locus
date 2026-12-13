"""Compare all six isolated validators at a common finalized checkpoint."""
import json
from concurrent.futures import ThreadPoolExecutor
from urllib.request import Request, urlopen

def rpc(i,method,*params):
    req=Request(f"http://127.0.0.1:{19800+i}/rpc",json.dumps(dict(
        jsonrpc="2.0",id=1,method=method,params=params)).encode(),
        {"Content-Type":"application/json"})
    with urlopen(req,timeout=45) as response:
        return json.load(response)["result"]

def probe(i, method, *args):
    try:
        return rpc(i, method, *args)
    except (OSError, ValueError, KeyError, TypeError):
        return None


def check_peers():
    with ThreadPoolExecutor(max_workers=6) as pool:
        heads = list(pool.map(lambda i: probe(i, "finalizedBlock"), range(6)))
        live = sorted((i for i,h in enumerate(heads) if h and h["slot"]>0),
                      key=lambda i: -heads[i]["slot"])
        if len(live) < 5:
            raise RuntimeError("No validator quorum")
        # Drop an isolated fast or slow outlier. Check the same block on every peer.
        for start in range(len(live)-4):
            group = live[start:start+5]
            reference = heads[group[-1]]
            if heads[group[0]]["slot"] - reference["slot"] > 5:
                continue
            eligible = [i for i in live if 0 <= heads[i]["slot"]-reference["slot"] <= 5
                        and (heads[i]["slot"] != reference["slot"] or heads[i] == reference)]
            if len(eligible) < 5:
                continue
            roots = dict(zip(eligible,pool.map(
                lambda i: probe(i,"stateRoot",reference["header_hash"]),eligible)))
            root = roots.get(group[-1])
            agreed = [i for i in eligible if roots[i] == root]
            if root and len(agreed) >= 5:
                # Prefer an exact witness of the shared checkpoint.
                return dict(heads=heads,reference=reference,root=root,
                            selected=min(i for i in agreed if heads[i]==reference),
                            excluded=sorted(set(range(6))-set(agreed)))
    raise RuntimeError("No shared finalized checkpoint")


if __name__=="__main__":
    print(json.dumps(check_peers()))

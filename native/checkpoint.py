"""Check a finalized JAM checkpoint from within the node network namespace."""
import json
import sys
from pathlib import Path
from cli import artifact
from native_client import rpc, _check_code
from protocol import receipt_at

deploy = json.loads(Path("deploy.json").read_text())
init = json.loads(Path("init.json").read_text())
abi, code = artifact(Path("art"))
sid = deploy["service"]
if deploy["codeHash"] != abi["codeHash"]:
    raise ValueError("code mismatch")
head = rpc("finalizedBlock")
if len(sys.argv) > 1:
    saved = json.loads(Path(sys.argv[1]).read_text())
    previous = saved["finalized"]
    if head["slot"] <= previous["slot"]:
        raise ValueError("finality has not advanced")
    if not saved["root"] or rpc("stateRoot",previous["header_hash"]) != saved["root"]:
        raise ValueError("previous root unavailable or changed")
    _check_code(rpc,abi,sid,previous["header_hash"])
_check_code(rpc,abi,sid,head["header_hash"])
r = receipt_at(sid,abi,head["header_hash"],bytes.fromhex(init["id"]))
if not r or not r["wroteState"] or r["signer"] != init["signer"] or r["accumulatedSlot"] != init["accumulatedSlot"]:
    raise ValueError("initialization receipt mismatch")
root = rpc("stateRoot",head["header_hash"])
if not root:
    raise ValueError("no state root")
print(json.dumps(dict(finalized=head,root=root,service=sid,receipt=r)))

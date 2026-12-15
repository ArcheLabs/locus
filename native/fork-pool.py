"""Fork a consistent local DevNode into a new directory. Never mutate the source."""
import json
from pathlib import Path
import sqlite3
import sys
from dev import deployment

source, target, artifact = map(Path, sys.argv[1:])
target.mkdir(mode=0o700)
old = sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True)
new = sqlite3.connect(target / "dev.sqlite")
old.backup(new)
old.close()
sid, metadata, height = new.execute("SELECT sid,abi,height FROM service").fetchone()
previous = json.loads(metadata)
proposed = deployment(artifact, sid)
next_abi = json.loads(proposed[1])
if new.execute("SELECT count(*) FROM jobs WHERE receipt IS NULL").fetchone()[0]:
    raise ValueError("Pending transactions")
if (previous["domain"] == next_abi["domain"] or previous["codeHash"] == next_abi["codeHash"]
        or next_abi["receiptFormat"] != "packet-v1" or "getPool" not in next_abi["queries"]
        or any(next_abi["storageTypes"][k] != v for k,v in previous["storageTypes"].items())
        or any(a not in next_abi["actions"] for a in previous["actions"])):
    raise ValueError("Incompatible pool fork")
with new:
    new.execute("UPDATE service SET sid=?,abi=?,code=?", proposed)
if new.execute("PRAGMA integrity_check").fetchone() != ("ok",):
    raise ValueError("Invalid database")
new.close()
print(json.dumps(dict(service=sid,codeHash=next_abi["codeHash"],confirmation="local",finalized=False)))
print("Forked at",height,file=sys.stderr)

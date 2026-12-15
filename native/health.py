"""Read the pinned deployment, report stale finality or low disk to systemd."""
import json
from pathlib import Path
import shutil
import time
from urllib.request import urlopen

root = Path("/var/lib/locus-jam")
deployment = json.loads((root / "deploy.json").read_text())
with urlopen("http://127.0.0.1:17877/v1/health", timeout=20) as response:
    current = json.load(response)
if current["service"] != deployment["service"] or current["codeHash"] != deployment["codeHash"]:
    raise SystemExit("Deployment mismatch")
if not current["writable"]:
    raise SystemExit("Read-only: no recent shared finalized checkpoint")
current["finalized"] = current["checkpoint"]["reference"]
print("Excluded validators",current["checkpoint"]["excluded"])
slot = current["finalized"]["slot"]
last = root / "last-finalized.json"
saved = json.loads(last.read_text()) if last.exists() else None
if saved and slot < saved["slot"]:
    raise SystemExit("Finalized slot regressed")
if not saved or slot > saved["slot"]:
    tmp = last.with_suffix(".tmp")
    tmp.write_text(json.dumps(current["finalized"]))
    tmp.replace(last)
elif saved != current["finalized"] or time.time()-last.stat().st_mtime > 180:
    raise SystemExit("Finalized header changed or stalled")
if shutil.disk_usage(root).free < 3*1024**3:
    raise SystemExit("Under 3 GiB free on JAM storage")
print("Jamixir finalized",slot)

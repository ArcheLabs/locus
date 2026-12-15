"""Serve the local Locus profile and DevNode from one guarded loopback socket."""
import json
import os
from pathlib import Path
import sys
import time
from types import SimpleNamespace

from aiohttp import web

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from dev import run, digest
from faucet import FaucetSigner, DAY
from native_client import decode_value


def read(name):
    return json.loads((ROOT / name).read_text())


class LocalFaucet(FaucetSigner):
    async def claim(self, request):
        recipient = await self.target(request)
        node = self.gateway
        db = node.db
        # No await between checking prior receipts and enqueueing. Claim and
        # packet share one transaction, including across process termination.
        pending = db.execute("SELECT id FROM jobs WHERE owner=? AND receipt IS NULL",
                             (self.owner,)).fetchone()
        if pending:
            return web.json_response(dict(error="pending", id=pending[0]), status=409)
        last = db.execute("""SELECT jobs.id,receipt FROM claims JOIN jobs USING(id)
            WHERE recipient=? AND json_extract(receipt,'$.wroteState')=1
            ORDER BY jobs.rowid DESC LIMIT 1""", (recipient,)).fetchone()
        if last:
            until = json.loads(last[1])["committedAt"] + DAY
            if until > time.time():
                return web.json_response(dict(error="cooldown", id=last[0], retryAt=until), status=429)
        layout = node.abi["storageTypes"][node.abi["queries"]["getPortfolio"]]
        raw = node.value(bytes(layout["prefix"]) + self.owner)
        if not raw or decode_value(layout, raw)["dot"] < self.amount:
            return web.json_response(dict(error="empty"), status=503)
        nonce = node.value(b"\0nonce/v1" + self.owner) or bytes(8)
        packet = self.sign(int.from_bytes(nonce, "little"), "0x" + recipient.hex())
        return node.enqueue(digest(packet), packet, self.owner, nonce,
                            on_insert=lambda db, tx: db.execute("INSERT INTO claims VALUES(?,?)", (tx, recipient)))


def configure(app, node):
    descriptor = read("deploy.json")
    if (descriptor["service"] != node.sid or descriptor["codeHash"] != node.abi["codeHash"]
            or descriptor["confirmation"] != "local" or node.abi.get("receiptFormat") != "packet-v1"):
        raise ValueError("DevNode service mismatch")
    seed_file = Path(os.environ["CREDENTIALS_DIRECTORY"]) / "faucet"
    key = json.loads(seed_file.read_text())
    dot, = [asset for asset in read("catalog.json")["assets"] if asset["key"] == "dot"]
    faucet = LocalFaucet(node, bytes.fromhex(key["seed"]), dot)
    if "0x" + faucet.owner.hex() != read("faucet-id.json")["address"]:
        raise ValueError("wrong faucet credential")
    node.db.execute("CREATE TABLE IF NOT EXISTS claims(id TEXT PRIMARY KEY, recipient BLOB NOT NULL)")
    app.router.add_post("/v1/faucet", faucet.claim)
    for filename, mime, paths in [
        ("index.html", "text/html", ["/", "/send", "/activity", "/swap", "/liquidity", "/liquidity/new", "/assets", "/faucet"]),
        ("main.js", "application/javascript", ["/main.js"]),
        ("main.css", "text/css", ["/main.css"]),
        ("minijam.ico", "image/x-icon", ["/minijam.ico", "/favicon.ico"]),
    ]:
        content = (ROOT / "public" / filename).read_bytes()
        async def page(request, data=content, content_type=mime):
            return web.Response(body=data, content_type=content_type)
        for path in paths:
            app.router.add_get(path, page)


if __name__ == "__main__":
    run(SimpleNamespace(data=Path(os.environ["STATE_DIRECTORY"]), engine=ROOT / "probe",
                        service=read("deploy.json")["service"], artifact=ROOT / "art",
                        port=int(os.getenv("LOCUS_PORT", "17878")), origin=os.getenv("LOCUS_PREVIEW_ORIGIN")), configure)

"""Bounded, single-writer faucet for one isolated dual-v1 deployment."""
import asyncio
import sqlite3
import time

from aiohttp import web
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from gateway import address
from native_client import dual_address, sign_dual
from protocol import digest, receipt_at

DAY = 86400


class FaucetSigner:
    def __init__(self, gateway, seed, asset):
        self.gateway = gateway
        self.key = Ed25519PrivateKey.from_private_bytes(seed)
        self.public = self.key.public_key().public_bytes_raw()
        self.owner = dual_address(0, self.public)
        if asset["key"] != "dot" or asset["symbol"] != "DOT" or asset["decimals"] != 10:
            raise ValueError("unexpected DOT configuration")
        self.asset = address(asset["assetId"])
        self.amount = 100 * 10**asset["decimals"]

    def sign(self, nonce, recipient):
        g = self.gateway
        return sign_dual(g.abi, g.sid, 0, self.public, self.key.sign, nonce,
                           "transfer", **{"from":self.owner, "assetId":self.asset,
                                          "to":address(recipient), "amount":self.amount})

    async def target(self, request):
        body = await request.json()
        if not isinstance(body,dict) or set(body)!={"address"}:
            raise ValueError("expected address only")
        target = address(body["address"])
        tags = (0,3,4,5) if self.gateway.abi.get("browserWallets") == "native-v1" else (0,5)
        if target[0] not in tags or not any(target[1:]) or target == self.owner:
            raise ValueError("invalid recipient")
        return target


class Faucet(FaucetSigner):
    def __init__(self, gateway, seed, asset, database):
        super().__init__(gateway, seed, asset)
        self.lock = asyncio.Lock()
        self.db = sqlite3.connect(database, check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.scope = f"{gateway.sid}/{gateway.abi['codeHash']}/{self.owner.hex()}"
        self.db.execute("""CREATE TABLE IF NOT EXISTS claims(
            scope TEXT, recipient TEXT, packet TEXT, nonce TEXT, created INTEGER,
            confirmed INTEGER, PRIMARY KEY(scope, packet))""")

    def prepare(self, recipient):
        g = self.gateway
        now = int(time.time())
        row = self.db.execute("SELECT * FROM claims WHERE scope=? AND confirmed IS NULL",
                              (self.scope,)).fetchone()
        if row:
            h = g.head()["header_hash"]
            r = receipt_at(g.sid, g.abi, h, bytes.fromhex(row["packet"]))
            if r:
                if r["signer"] != "0x"+self.owner.hex() or r["nonce"] != row["nonce"]:
                    raise ValueError("receipt mismatch")
                with self.db:
                    self.db.execute("UPDATE claims SET confirmed=? WHERE scope=? AND packet=?",
                                    (row["created"] if r["wroteState"] else 0, self.scope, row["packet"]))
                row = None
            elif row["recipient"] != recipient or now-row["created"] < 180:
                return dict(error="pending", id=row["packet"]), 409
        previous = self.db.execute("""SELECT packet,confirmed FROM claims WHERE scope=? AND
            recipient=? AND confirmed>? ORDER BY confirmed DESC LIMIT 1""",
            (self.scope, recipient, now-DAY)).fetchone()
        if previous:
            return dict(error="cooldown", id=previous["packet"], retryAt=previous["confirmed"]+DAY), 429
        account = g.read("getPortfolio", [self.owner])["rows"][0]
        if int((account["value"] or {}).get("dot",0)) < self.amount:
            return dict(error="empty"), 503
        nonce = int(account["nonce"])
        packet = self.sign(nonce, recipient)
        key = digest(packet).hex()
        if row and key != row["packet"]:
            return dict(error="pending", id=row["packet"]), 409
        with self.db:
            # Ed25519 is deterministic. A retry must reproduce the identical packet.
            if row:
                self.db.execute("UPDATE claims SET created=? WHERE scope=? AND packet=?",
                                (now,self.scope,key))
            else:
                self.db.execute("INSERT INTO claims VALUES(?,?,?,?,?,NULL)",
                                (self.scope,recipient,key,str(nonce),now))
        return ("transfer",packet,self.owner,nonce), 202

    async def claim(self, request):
        target = await self.target(request)
        async with self.lock:
            g = self.gateway
            if g.active and not g.active.done():
                return web.json_response({"error":"busy"},status=409)
            result, status = await asyncio.to_thread(self.prepare,"0x"+target.hex())
            if status != 202:
                return web.json_response(result,status=status)
            key = digest(result[1]).hex()
            if key in g.jobs and g.jobs[key][0][-1]["state"] in ("unknown","rejected"):
                del g.jobs[key]
            return g.enqueue(result)

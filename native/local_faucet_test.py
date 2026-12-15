import json
import sqlite3
import unittest
from unittest.mock import AsyncMock, patch

from dev import Node
from devnode import LocalFaucet

DOT = dict(key="dot", symbol="DOT", decimals=10, assetId="0x"+"34"*32)
TARGET = "0x05"+"ab"*31


class TestLocalFaucet(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        db = sqlite3.connect(":memory:")
        self.addCleanup(db.close)
        db.executescript("""
            CREATE TABLE claims(id PRIMARY KEY,recipient);
            CREATE TABLE jobs(id PRIMARY KEY,packet,owner,nonce,receipt);
            CREATE TABLE kv(key PRIMARY KEY,value);
        """)
        abi = dict(actions=[dict(auth="dual-v1")], queries={"getPortfolio":"balances"},
                   storageTypes={"balances":dict(prefix=[1], fields=[dict(name="dot",type="u64")],record=True)})
        self.node = Node(db,None,None,1000,abi)
        self.request = AsyncMock()
        self.request.json.return_value = {"address":TARGET}

    def funded(self):
        pool = LocalFaucet(self.node,bytes(range(32)),DOT)
        self.node.db.execute("INSERT OR REPLACE INTO kv VALUES(?,?)",
                             (bytes([1]) + pool.owner, pool.amount.to_bytes(8,"little")))
        self.node.db.commit()
        return pool

    async def test_cooldown_starts_at_commit(self):
        with patch.object(LocalFaucet,"sign",return_value=b"packet"):
            pool = self.funded()
            self.assertEqual((await pool.claim(self.request)).status,202)
            self.assertEqual((await self.funded().claim(self.request)).status,409)
            with self.node.db:
                self.node.db.execute("UPDATE jobs SET receipt=?", (json.dumps(dict(wroteState=True,committedAt=100000)),))
            with patch("time.time",return_value=186399):
                response = await self.funded().claim(self.request)
                self.assertEqual(response.status,429)
                self.assertEqual(json.loads(response.body)["retryAt"],186400)

    async def test_claim_failure_rolls_back_job(self):
        pool = self.funded()
        self.node.db.execute("CREATE TRIGGER fail BEFORE INSERT ON claims BEGIN SELECT RAISE(ABORT,'fail'); END")
        with patch.object(pool,"sign",return_value=b"packet"), self.assertRaises(sqlite3.IntegrityError):
            await pool.claim(self.request)
        self.assertFalse(self.node.db.execute("SELECT * FROM jobs").fetchall())

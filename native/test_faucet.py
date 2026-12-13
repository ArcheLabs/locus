import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

from faucet import Faucet

TARGET="0x05"+"ab"*31
DOT=dict(key="dot",symbol="DOT",decimals=10,assetId="0x"+"34"*32)


class ClaimTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.g=SimpleNamespace(sid=123,abi={"codeHash":"test"},head=lambda:{"header_hash":"snapshot"},
                               read=Mock(return_value={"rows":[{"nonce":"1","value":{"dot":"1000000000000"}}]}))
        self.sign=patch("faucet.sign_dual",return_value=b"fixed-packet").start()
        self.receipt=patch("faucet.receipt_at",return_value=None).start()
        self.addCleanup(patch.stopall)

    def create(self):
        f=Faucet(self.g,bytes(range(32)),DOT,Path(self.tmp.name)/"db")
        self.addCleanup(f.db.close)
        return f

    def test_restart_and_cooldown(self):
        f=self.create()
        self.assertEqual(f.prepare(TARGET)[1],202)
        self.assertEqual(self.sign.call_args.kwargs["amount"],100*10**10)
        self.assertEqual(self.sign.call_args.kwargs["to"].hex(),TARGET[2:])
        reopened=self.create()
        self.assertEqual(reopened.prepare(TARGET)[1],409)
        self.receipt.return_value=dict(signer="0x"+f.owner.hex(),nonce="1",wroteState=True)
        self.assertEqual(reopened.prepare(TARGET)[1],429)
        self.assertEqual(self.sign.call_count,1)

    def test_replay_requires_identical_packet(self):
        f=self.create()
        with patch("faucet.time.time",return_value=100000):
            f.prepare(TARGET)
        self.assertEqual(f.prepare("0x00"+"cd"*31)[1],409)
        self.sign.return_value=b"different"
        self.assertEqual(f.prepare(TARGET)[1],409)
        self.sign.return_value=b"fixed-packet"
        self.assertEqual(f.prepare(TARGET)[1],202)

    def test_empty_does_not_sign(self):
        self.g.read.return_value["rows"][0]["value"]["dot"]="0"
        self.assertEqual(self.create().prepare(TARGET)[1],503)
        self.sign.assert_not_called()

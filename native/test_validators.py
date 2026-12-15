import unittest
from unittest.mock import patch

from validators import check_peers


class ValidatorSelection(unittest.TestCase):
    def check(self, slots, mismatched=()):
        def read(i, method, *args):
            if slots[i] is None:
                raise TimeoutError()
            if method == "finalizedBlock":
                return dict(slot=slots[i], header_hash=str(slots[i]))
            self.assertEqual(method,"stateRoot")
            return "other" if i in mismatched else "canonical"

        with patch("validators.rpc",read):
            return check_peers()

    def test_stale_primary(self):
        result=self.check([5,50,50,50,50,51])
        self.assertEqual(result["excluded"],[0])
        self.assertEqual(result["selected"],1)

    def test_unreachable_primary(self):
        result=self.check([None,50,50,50,50,51])
        self.assertEqual(result["excluded"],[0])

    def test_unverified_head_cannot_lead(self):
        result=self.check([100,50,50,50,50,50])
        self.assertEqual(result["reference"]["slot"],50)
        self.assertNotEqual(result["selected"],0)

    def test_refuse_split_or_insufficient_evidence(self):
        for slots,bad in (([10,10,10,50,50,50],()),([50]*6,(1,2)),
                          ([50]*4+[None,None],()),([0]*6,())):
            with self.assertRaises(RuntimeError):
                self.check(slots,bad)

"""Bounded, single-writer faucet for one isolated dual-v1 deployment."""
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from gateway import address
from native_client import dual_address, sign_dual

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

"""Confirm dual-v1 and packet-v1 using an ephemeral non-issuer before installation."""
import json
import sys
from pathlib import Path
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from dev import deployment, digest, execute
from native_client import dual_address, sign_dual

descriptor = json.loads(Path("deploy.json").read_text())
sid, metadata, code = deployment(Path("art"), descriptor["service"])
assert descriptor["codeHash"] == "0x" + digest(code)
abi = json.loads(metadata)
key = Ed25519PrivateKey.generate()
public = key.public_key().public_bytes_raw()
owner = dual_address(0, public)
packet = sign_dual(abi, sid, 0, public, key.sign, 0, "initialize", **{"from":owner})
_, output, after = execute(sys.argv[1], "art/jam-native-service.jam", sid, 1, packet, {})
receipt = after[b"\0receipt/v1" + bytes.fromhex(digest(packet))]
assert output and receipt == owner + bytes(8) + (1).to_bytes(4, "little") + bytes(1)
assert not any(k.startswith(b"\1") for k in after)
print("PASS dual-v1 packet-v1 non-issuer wroteState=false")

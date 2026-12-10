import assert from "node:assert/strict";
import test from "node:test";
import { verifyPqcCapability } from "../src/network/pqcCapability.ts";

test("PQC requires opt-in and the finalized code hash for the selected service", async () => {
  const genesisHash = "0x" + "aa".repeat(32);
  const codeHash = "0x" + "bb".repeat(32);
  const blockHash = "0x" + "cc".repeat(32);
  const deployment = { genesisHash, serviceId: 42, codeHash, cryptoCapabilities: { mlDsa65: true, codeHash } };
  const rpc = {
    async finalizedContext() { return { blockHash }; },
    async call(method, params) {
      assert.equal(method, "minijam_getServiceInfoAt");
      assert.deepEqual(params, [blockHash, 42]);
      return codeHash;
    },
  };
  assert.equal(await verifyPqcCapability(deployment, rpc), `${genesisHash}:42:${codeHash}`);
  assert.equal(await verifyPqcCapability({ ...deployment, cryptoCapabilities: undefined }, rpc), null);
  assert.equal(await verifyPqcCapability(deployment, { ...rpc, call: async () => blockHash }), null);
  assert.equal(await verifyPqcCapability(deployment, { ...rpc, call: async () => { throw new Error("Offline"); } }), null);
});

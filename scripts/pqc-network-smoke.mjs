// Build the SDK with node node_modules/typescript/bin/tsc -p tsconfig.json before running.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { asWorkRpc, FetchRpcTransport, JamScriptClient, MlDsa65OwnershipSigner } from "@jamscript/client";
import { LocusClient } from "../dist/sdk/index.js";
import { verifyPqcCapability } from "../web/src/network/pqcCapability.ts";

const [descriptorPath] = process.argv.slice(2);
if (!descriptorPath) throw new Error("Pass the deployment descriptor of a disposable PQC preview service.");
const deployment = JSON.parse(await readFile(descriptorPath, "utf8"));
const endpoint = new URL(deployment.backendUrl);
if (endpoint.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname)) {
  throw new Error("The backend must use HTTPS or loopback.");
}
const transport = asWorkRpc(new FetchRpcTransport(endpoint.href));
const jam = new JamScriptClient(deployment, transport);
await jam.validateDeployment();
assert.ok(await verifyPqcCapability(deployment, transport), "PQC capability must match the finalized code hash");

const ownerSigner = MlDsa65OwnershipSigner.generate();
const delegateSigner = MlDsa65OwnershipSigner.generate();
const assetId = new Uint8Array(randomBytes(32));
try {
  const owner = await ownerSigner.getController();
  const delegate = await delegateSigner.getController();
  const ownerClient = new LocusClient(jam, { subject: owner, signer: ownerSigner });
  const delegateClient = new LocusClient(jam, { subject: owner, signer: delegateSigner });

  async function finalized(action, submission) {
    const { transactionId, actionHash } = await submission;
    const result = await ownerClient.waitForActionByHash(transactionId, actionHash, { timeoutMs: 180_000 });
    assert.equal(result.actionReceipt.status, "applied");
    assert.equal(result.actionHash.toLowerCase(), actionHash.toLowerCase());
    console.log(JSON.stringify({ action, transactionId, actionHash, status: "finalized" }));
  }

  await finalized("createAsset", ownerClient.createAsset(assetId, "PQC smoke asset", "PQCS", 0, 100n));
  assert.equal(await ownerClient.balanceOfFinalized(assetId, owner), 100n);
  await finalized("transfer", ownerClient.transfer(assetId, delegate, 10n));
  await finalized("addController", ownerClient.addController(delegate));
  assert.equal(await ownerClient.getControllerStatusFinalized(owner, delegate), "active");
  await finalized("delegatedTransfer", delegateClient.transfer(assetId, delegate, 5n));
  assert.equal(await ownerClient.balanceOfFinalized(assetId, owner), 85n);
  assert.equal(await ownerClient.balanceOfFinalized(assetId, delegate), 15n);
  await finalized("revokeController", ownerClient.revokeController(delegate));
  assert.equal(await ownerClient.getControllerStatusFinalized(owner, delegate), "revoked");
} finally {
  ownerSigner.lock();
  delegateSigner.lock();
}

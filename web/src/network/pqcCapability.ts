type Deployment = { genesisHash: string; serviceId: number; codeHash: string; cryptoCapabilities?: unknown };
type Rpc = {
  finalizedContext(): Promise<{ blockHash: string }>;
  call<T>(method: string, params: unknown): Promise<T>;
};
const hash = /^0x[0-9a-f]{64}$/i;

export async function verifyPqcCapability(deployment: Deployment, rpc: Rpc): Promise<string | null> {
  const value = deployment.cryptoCapabilities;
  if (!value || typeof value !== "object" || !("mlDsa65" in value) || value.mlDsa65 !== true) return null;
  if (!hash.test(deployment.genesisHash) || !hash.test(deployment.codeHash) || !("codeHash" in value) || typeof value.codeHash !== "string") return null;
  const expected = deployment.codeHash.toLowerCase();
  if (value.codeHash.toLowerCase() !== expected) return null;
  try {
    const { blockHash } = await rpc.finalizedContext();
    if (!hash.test(blockHash)) return null;
    const codeHash = await rpc.call<unknown>("minijam_getServiceInfoAt", [blockHash, deployment.serviceId]);
    return typeof codeHash === "string" && codeHash.toLowerCase() === expected
      ? `${deployment.genesisHash.toLowerCase()}:${deployment.serviceId}:${expected}`
      : null;
  } catch {
    return null;
  }
}

import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { asWorkRpc, FetchRpcTransport } from "@jamscript/client";
import { verifyPqcCapability } from "../web/src/network/pqcCapability.ts";

const [artifactDir, receiptPath, backend, output] = process.argv.slice(2);
if (!artifactDir || !receiptPath || !backend || !output) {
  throw new Error("Usage: node scripts/write-pqc-preview-deployment.mjs <artifact-dir> <deploy-receipt.json> <backend-url> <new-descriptor.json>");
}

const hash = /^0x[0-9a-f]{64}$/i;
const load = async (path) => JSON.parse(await readFile(path, "utf8"));
const [build, abi, receipt, active] = await Promise.all([
  load(join(artifactDir, "build.json")),
  load(join(artifactDir, "service.abi.json")),
  load(receiptPath),
  load(new URL("../web/public/deployments/testnet.json", import.meta.url)),
]);

const backendUrl = new URL(backend);
const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(backendUrl.hostname);
if (
  (backendUrl.protocol !== "https:" && !(loopback && backendUrl.protocol === "http:")) ||
  backendUrl.username || backendUrl.password || backendUrl.search || backendUrl.hash
) {
  throw new Error("Supply a credential-free HTTPS backend or a loopback HTTP backend.");
}
const { serviceId, finalizedBlock, network } = receipt;
const codeHash = build.code_hash;
const serviceKey = build.serviceKey;
const genesisHash = network?.genesisHash;
const networkDomain = network?.networkDomain;
if (
  receipt.status !== "PASS" || receipt.finalized !== true ||
  network?.kind !== "minijam" || !hash.test(finalizedBlock?.blockHash ?? "") ||
  !Number.isInteger(serviceId) || serviceId < 0 || serviceId > 0xffffffff ||
  ![codeHash, serviceKey, genesisHash, networkDomain].every((value) => typeof value === "string" && hash.test(value)) ||
  receipt.codeHash?.toLowerCase() !== codeHash.toLowerCase() || abi.abiVersion !== 1
) {
  throw new Error("The deployment receipt and artifact must identify a finalized MiniJAM service with ABI version 1.");
}
if (genesisHash.toLowerCase() !== active.genesisHash.toLowerCase() ||
    networkDomain.toLowerCase() !== genesisHash.toLowerCase()) {
  throw new Error("The deployment receipt must match the Locus TestNet genesis and network domain.");
}
if (serviceId === active.serviceId || serviceKey.toLowerCase() === active.serviceKey.toLowerCase()) {
  throw new Error("The preview must have a separate service ID and key on the Locus TestNet.");
}
const descriptor = {
  format: 1,
  network: "testnet",
  backendUrl: backendUrl.href,
  genesisHash,
  networkDomain,
  serviceId,
  serviceKey,
  codeHash,
  abiVersion: abi.abiVersion,
  abi,
  cryptoCapabilities: { mlDsa65: true, codeHash },
};
const rpc = asWorkRpc(new FetchRpcTransport(descriptor.backendUrl));
if ((await rpc.genesisHash()).toLowerCase() !== genesisHash.toLowerCase()) {
  throw new Error("The backend returned a different genesis hash.");
}
if (!(await verifyPqcCapability(descriptor, rpc))) {
  throw new Error("The preview service code hash could not be verified on the finalized chain.");
}
await writeFile(output, JSON.stringify(descriptor, null, 2) + "\n", { flag: "wx" });
console.log(`PQC_PREVIEW_DESCRIPTOR_WRITTEN=${output}`);

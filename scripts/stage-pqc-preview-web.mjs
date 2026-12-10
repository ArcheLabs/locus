import assert from "node:assert/strict";
import { access, cp, mkdir, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const [descriptorPath, outputPath] = process.argv.slice(2);
if (!descriptorPath || !outputPath) {
  throw new Error("Usage: node scripts/stage-pqc-preview-web.mjs <verified-preview-descriptor.json> <new-web-directory>");
}

const source = await realpath(fileURLToPath(new URL("../web/dist/", import.meta.url)));
const requestedOutput = resolve(outputPath);
const output = join(await realpath(dirname(requestedOutput)), basename(requestedOutput));
assert.ok(output !== source && !output.startsWith(source + sep), "Place the preview outside the source build");
const load = async (path) => JSON.parse(await readFile(path, "utf8"));
const [active, networks, descriptor] = await Promise.all([
  load(join(source, "deployments/testnet.json")),
  load(join(source, "locus-networks.json")),
  load(descriptorPath),
  access(join(source, "index.html")),
]);

const { format, network, genesisHash, networkDomain, serviceId, serviceKey, codeHash, abiVersion, abi } = descriptor;
const backend = new URL(descriptor.backendUrl);
assert.equal(backend.protocol, "https:", "Preview requires an HTTPS Backend");
assert.ok(!(backend.username || backend.password || backend.search || backend.hash), "Backend URL must be credential-free");
assert.equal(format, 1);
assert.equal(network, "testnet");
assert.equal(genesisHash.toLowerCase(), active.genesisHash.toLowerCase());
assert.equal(networkDomain.toLowerCase(), genesisHash.toLowerCase());
assert.ok(Number.isInteger(serviceId) && serviceId >= 0 && serviceId <= 0xffffffff);
assert.notEqual(serviceId, active.serviceId);
assert.match(serviceKey, /^0x[0-9a-f]{64}$/i);
assert.notEqual(serviceKey.toLowerCase(), active.serviceKey.toLowerCase());
assert.match(codeHash, /^0x[0-9a-f]{64}$/i);
assert.notEqual(codeHash.toLowerCase(), active.codeHash.toLowerCase());
assert.equal(abiVersion, 1);
assert.equal(abi?.abiVersion, abiVersion);
assert.equal(descriptor.cryptoCapabilities?.mlDsa65, true);
assert.equal(descriptor.cryptoCapabilities.codeHash.toLowerCase(), codeHash.toLowerCase());

const deploymentUrl = "deployments/testnet-pqc-preview.json";
const json = (value) => JSON.stringify(value, null, 2) + "\n";
networks.defaultNetwork = "testnet";
Object.assign(networks.networks.testnet, {
  label: "MiniJAM TestNet PQC Preview",
  backendUrl: backend.href,
  deploymentUrl,
});

await mkdir(output);
try {
  for (const name of await readdir(source)) {
    await cp(join(source, name), join(output, name), { recursive: true, force: false, errorOnExist: true });
  }
  await writeFile(join(output, deploymentUrl), json({
    format, network, backendUrl: backend.href, genesisHash, networkDomain, serviceId,
    serviceKey, codeHash, abiVersion, abi, cryptoCapabilities: { mlDsa65: true, codeHash },
  }), { flag: "wx" });
  await writeFile(join(output, "locus-networks.json"), json(networks));
} catch (error) {
  await rm(output, { recursive: true });
  throw error;
}
console.log(`PQC_PREVIEW_WEB_STAGED=${output}`);

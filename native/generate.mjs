import { pool } from "./pool.mjs";
// Generate a closed six-asset service from the same catalog as the Locus UI.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CURATED_ASSETS } from "../scripts/curated/config.mjs";

const [identity, output] = process.argv.slice(2);
const { address: issuer, profile } = JSON.parse(await readFile(identity, "utf8"));
if (profile !== "dual-v1" || !/^0x(00|05)[a-f0-9]{62}$/.test(issuer)) throw Error("Expected a dual-v1 issuer");
const assets = CURATED_ASSETS.map(({key, symbol, name, class: category, decimals, icon, assetId, initialSupply}) => ({
  key, symbol, name, category, decimals, icon, assetId: "0x" + Buffer.from(assetId).toString("hex"),
  totalSupply: initialSupply.toString(),
}));
for (const field of ["key", "assetId"]) {
  if (new Set(assets.map(a => a[field])).size !== assets.length) throw Error("Duplicate asset");
}
function word(text) {
  const bytes = Buffer.from(text);
  if (!bytes.length || bytes.length > 32 || bytes.includes(0)) throw Error("Invalid text field");
  return "0x" + bytes.toString("hex").padEnd(64, "0");
}
function fields(value) {
  return "{ " + assets.map(a => {
    if (!/^[a-z]+$/.test(a.key)) throw Error("Invalid asset key");
    return a.key + ": " + value(a);
  }).join(", ") + " }";
}
const zero = fields(() => "0n");
const service = `import { action, wallet, stateMap, record, address, u64, query } from "jam";

const Asset = record({ issuer: address, symbol: address, name: address, decimals: u64, totalSupply: u64 });
const Portfolio = record(${fields(() => "u64")});
const assets = stateMap({ schema: "locus/assets/v1", key: address, value: Asset });
const balances = stateMap({ schema: "locus/balances/v1", key: address, value: Portfolio });

export const initialize = action({
  auth: wallet(),
  input: { from: address },
  execute(ctx, input) {
    const first = assets.get("${assets[0].assetId}") ?? { issuer: input.from, symbol: input.from, name: input.from, decimals: 0n, totalSupply: 0n };
    if (input.from === "${issuer}" && first.totalSupply === 0n) {
${assets.map(a => `      assets.set("${a.assetId}", { issuer: input.from, symbol: "${word(a.symbol)}", name: "${word(a.name)}", decimals: ${a.decimals}n, totalSupply: ${a.totalSupply}n });`).join("\n")}
      balances.set(input.from, ${fields(a => a.totalSupply + "n")});
    }
  },
});

export const transfer = action({
  auth: wallet(),
  input: { from: address, assetId: address, to: address, amount: u64 },
  execute(ctx, input) {
    if (input.from !== input.to && input.amount > 0n) {
      const sender = balances.get(input.from) ?? ${zero};
      const recipient = balances.get(input.to) ?? ${zero};
${assets.map(a => `      if (input.assetId === "${a.assetId}" && sender.${a.key} >= input.amount) {
        balances.set(input.from, ${fields(b => "sender." + b.key + (a === b ? " - input.amount" : ""))});
        balances.set(input.to, ${fields(b => "recipient." + b.key + (a === b ? " + input.amount" : ""))});
      }`).join("\n")}
    }
  },
});

${process.argv.includes("--markets") ? pool(issuer, zero, fields, assets) : process.argv.includes("--pool") ? pool(issuer, zero, fields) : ""}
export const getAsset = query(assets);
export const getPortfolio = query(balances);
`;
await mkdir(output);
await writeFile(join(output, "service.ts"), service);
await writeFile(join(output, "catalog.json"), JSON.stringify({issuer, assets}, null, 2));

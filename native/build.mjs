import { createRequire } from "node:module";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const { build } = createRequire(join(root, "web/package.json"))("esbuild");
const [work, jam] = process.argv.slice(2).map(x => resolve(x));
const read = async name => JSON.parse(await readFile(join(work, name), "utf8"));
const receipt = await read("deploy.json");
const abi = await read("art/native.abi.json");
const catalog = await read("src/catalog.json");
if (receipt.confirmation !== "local" || receipt.codeHash !== abi.codeHash || abi.receiptFormat !== "packet-v1" ||
    abi.actions.some(a => a.auth !== "dual-v1") || catalog.assets.length !== 6) throw Error("Invalid deployment");
const previousHashes = [];
for (const path of (process.env.LOCUS_PREVIOUS_DEPLOYMENT ?? "").split(":").filter(Boolean)) {
  const prior=JSON.parse(await readFile(path,"utf8"));
  if(prior.service!==receipt.service || prior.confirmation!=="local" || receipt.confirmation!=="local" ||
      !/^0x[0-9a-f]{64}$/.test(prior.codeHash) || prior.codeHash===abi.codeHash ||
      previousHashes.includes(prior.codeHash)) throw Error("Invalid previous deployment");
  previousHashes.push(prior.codeHash);
}
const check = join(work, "native-tsconfig.json");
await writeFile(check, JSON.stringify({
  extends: join(root, "web/tsconfig.json"),
  compilerOptions: { paths: {
    "@archelabs/locus": [join(root, "sdk/src/index.ts")],
    "@jamscript/client/native": [join(jam, "packages/client/dist/native.d.ts")],
  } },
  include: [join(root, "web/native/main.tsx"), join(root, "web/src/vite-env.d.ts")],
}));
execFileSync(process.execPath,[join(root,"web/node_modules/typescript/bin/tsc"), "-p", check],{stdio:"inherit"});
const outdir = join(work, "public");
await mkdir(outdir, {recursive:true});
await build({
  entryPoints: [join(root, "web/src/main.tsx")],
  plugins: [{name:"devnode-app",setup(builder){
    builder.onResolve({filter:/^\.\/application\.js$/}, args =>
      args.importer === join(root,"web/src/main.tsx") ? {path:join(root,"web/native/main.tsx")} : undefined);
  }}], outdir, bundle: true, jsx: "automatic",
  footer: {css: "/*! " + await readFile(join(root, "web/src/fonts/Inter-OFL.txt"), "utf8") + " */"},
  nodePaths: [join(root, "web/node_modules")], loader: {".svg":"dataurl", ".woff2":"dataurl"},
  alias: {"@jamscript/client/native": join(jam, "packages/client/dist/native.js")},
  define: {"import.meta.env.DEV":"false", "import.meta.env.BASE_URL": JSON.stringify("/"), __LOCUS_NATIVE__: JSON.stringify({abi, previousHashes, service:receipt.service, ...catalog}),
           "process.env.NODE_ENV": '"production"'},
});
await copyFile(join(root, "web/public/minijam.ico"), join(outdir, "minijam.ico"));
await writeFile(join(outdir, "index.html"), `<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Locus · JAM</title><link rel="icon" href="/minijam.ico" type="image/x-icon" sizes="any"><link rel="stylesheet" href="/main.css"></head>
<body><div id="root"></div><script src="/main.js"></script></body></html>`);

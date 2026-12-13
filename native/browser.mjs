// Isolated network only. Run from the deployment work directory, outside public/.
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";

const read = name => JSON.parse(readFileSync(name, "utf8"));
const {service} = read("deploy.json");
const {assets,issuer} = read("src/catalog.json");
const browser = await chromium.launch({executablePath:process.env.CHROMIUM});
const cli = (...args) => JSON.parse(execFileSync("jams", ["native",...args], {
  encoding:"utf8", stdio:["ignore","pipe","inherit"], timeout:210000,
}));
async function create(kind,width) {
  const page = await browser.newPage({viewport:{width,height:900},locale:"en-US"});
  page.on("pageerror", err => console.error(err.message));
  page.setDefaultTimeout(15000);
  await page.goto("http://127.0.0.1:5173");
  await page.getByRole("button",{name:kind}).click();
  await page.getByText(/Finalized #/).waitFor();
  assert.equal(await page.locator("[data-asset]").count(),6);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  return {page,address:await page.locator("[data-address]").getAttribute("data-address")};
}
async function refresh({page},symbol,expected) {
  await page.getByRole("button",{name:"Refresh"}).click();
  await page.waitForFunction(([symbol,expected]) =>
    document.querySelector('[data-asset="'+symbol+'"] > span:last-child')?.textContent === expected,
    [symbol,expected]);
}
async function send({page},target,amount) {
  await page.locator(".native-to").fill(target.address);
  await page.locator("#native-amount").fill(amount);
  const submitted = page.waitForResponse(r =>
    r.request().method() === "POST" && new URL(r.url()).pathname === "/v1/transactions");
  await page.getByRole("button",{name:"Send",exact:true}).click();
  const {id:packetId} = await (await submitted).json();
  assert.match(packetId, /^[0-9a-f]{64}$/);
  console.log(JSON.stringify({amount,id:packetId}));
  await page.locator('.native-receipt[data-status="finalized"],[role="alert"]').first().waitFor({timeout:190000});
  const status = await page.locator(".native-receipt strong").textContent();
  assert.equal(status, "Transfer confirmed");
  const id = await page.locator(".native-receipt code").textContent();
  assert.equal(id,packetId);
  return id;
}
try {
  const a = await create("ML-DSA-65",1100);
  const b = await create("Ed25519",390);
  console.log(JSON.stringify({a:a.address,b:b.address}));
  const dot = assets.find(x=>x.key==="dot");
  const start = cli("query",String(service),"getPortfolio",issuer,"--abi","art/native.abi.json").values[issuer];
  const funding = cli("call","art",String(service),"transfer","--key","issuer","--args",
    JSON.stringify({assetId:dot.assetId, to:a.address, amount:100*10**dot.decimals}));
  console.log(JSON.stringify(funding));
  assert.equal(funding.wroteState,true);
  await refresh(a,"dot","100");
  await a.page.screenshot({path:"desktop.png",fullPage:true});
  await send(a,b,"30");
  await refresh(b,"dot","30");
  await b.page.screenshot({path:"mobile.png",fullPage:true});
  await send(b,a,"5");
  await refresh(a,"dot","75");
  const state = cli("query",String(service),"getPortfolio",issuer,a.address,b.address,"--abi","art/native.abi.json","--nonces");
  const scale = 10**dot.decimals;
  assert.equal(state.values[a.address].dot,75*scale);
  assert.equal(state.values[b.address].dot,25*scale);
  for (const x of assets) {
    assert.equal(state.values[issuer][x.key],start[x.key]-(x===dot?100*scale:0));
    if (x!==dot) for (const wallet of [a,b]) assert.equal(state.values[wallet.address][x.key],0);
  }
  console.log("PASS",JSON.stringify(state));
} finally {await browser.close();}

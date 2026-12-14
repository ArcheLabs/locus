// Ephemeral Chromium contexts. No submissions or faucet requests.
import {chromium} from "playwright-core";
import {randomBytes} from "node:crypto";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM});
const password=randomBytes(24).toString("hex");
const legacy="locus.jam.wallet.v1";
const old=JSON.stringify({kind:"ed25519",address:"0x00"+"12".repeat(31),data:"AA=="});
const origin=process.argv[2]??"http://127.0.0.1:17878";
async function open(record){
  const page=await browser.newPage({locale:"en-US"});
  if(process.env.LOCAL_ASSETS)await page.route("**/main.*",r=>r.fulfill({path:process.env.LOCAL_ASSETS+new URL(r.request().url()).pathname}));
  await page.goto(origin);
  if(record){
    await page.evaluate(([k,v])=>localStorage.setItem(k,v),[legacy,record]);
    await page.reload();
  }
  await page.locator(".topbar .wallet-connect-button").click();
  assert.equal(await page.locator("[data-wallet]").count(),4);
  assert.doesNotMatch(await page.locator("[data-wallet=pqc]").innerText(),/Ed25519/i);
  await page.locator("[data-wallet=pqc]").click();
  await page.locator(".local-algorithm").waitFor();
  assert.doesNotMatch(await page.locator(".native-connect").innerText(),/Ed25519/i);
  return page;
}
async function submit(page){
  for(const el of await page.locator('input[type=password]').all())await el.fill(password);
  await page.locator(".jam-open").click();
}
async function account(page){
  await page.locator(".topbar .identity-trigger").click();
  return page.locator("[data-address]").getAttribute("data-address");
}
try{
  const page=await open(old);
  await submit(page);
  const address=await account(page);
  assert.match(address,/^0x05/);
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),legacy),old);
  const download=page.waitForEvent("download");
  await page.getByRole("button",{name:"Back up wallet"}).click();
  const backup=readFileSync(await (await download).path());
  assert.equal(JSON.parse(backup).kind,"ml-dsa-65");
  await page.reload();
  assert.equal(await account(page),address);
  await page.close();
  const other=await open();
  await other.getByRole("button",{name:"Import wallet"}).click();
  const upload=buffer=>other.locator('input[type=file]').setInputFiles({name:"backup.json",mimeType:"application/json",buffer});
  await upload(Buffer.from(old));
  await submit(other);
  await other.getByText("Select an ML-DSA-65 wallet backup.").waitFor();
  await upload(backup);
  await submit(other);
  assert.equal(await account(other),address);
  await other.close();
  const prior=await open(backup.toString());
  await submit(prior);
  assert.equal(await account(prior),address);
  console.log("PASS: ML-DSA-65 create, export, tab restore, import, legacy unlock, Ed25519 rejection and preservation");
}finally{await browser.close();}

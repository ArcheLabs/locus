// Isolated network only. Run from the deployment work directory, outside public/.
import { chromium } from "playwright-core";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = name => JSON.parse(readFileSync(name, "utf8"));
assert.equal(read("deploy.json").confirmation,"local");
const origin = process.env.LOCUS_TEST_FORK==="1" ? "http://127.0.0.1:17879" : "http://127.0.0.1:17878";
const browser = await chromium.launch({executablePath:process.env.CHROMIUM});
async function create(width) {
  const page = await browser.newPage({viewport:{width,height:900},locale:"en-US"});
  page.on("pageerror", err => console.error(err.message));
  page.setDefaultTimeout(90000);
  await page.goto(origin+"/");
  await page.locator(".wallet-connect-button:visible").first().click();
  if(await page.locator('[data-wallet=pqc]').count())await page.locator('[data-wallet=pqc]').click();
  const secret = randomBytes(24).toString("hex");
  const password = page.getByLabel("Password",{exact:true});
  await page.getByText("ML-DSA-65",{exact:true}).waitFor();
  await password.fill(secret);
  await page.getByLabel("Confirm password").fill(secret);
  await page.locator(".jam-open").click();
  const menu=()=>page.locator(".identity-trigger:visible").first().click();
  await menu();
  const account=page.locator("[data-address]");
  await account.waitFor();
  const address=await account.getAttribute("data-address");
  const download=page.waitForEvent("download");
  await page.getByRole("button",{name:"Back up wallet"}).click();
  const backup=await (await download).path();
  const other=await browser.newPage({locale:"en-US"});
  await other.goto(page.url());
  await other.locator(".wallet-connect-button:visible").first().click();
  if(await other.locator('[data-wallet=pqc]').count())await other.locator('[data-wallet=pqc]').click();
  await other.getByRole("button",{name:"Import wallet"}).click();
  await other.locator('input[type=file]').setInputFiles(backup);

  await other.getByLabel("Password",{exact:true}).fill(secret);
  await other.getByRole("button",{name:"Import",exact:true}).click();
  await other.locator(".identity-trigger:visible").first().click();
  assert.equal(await other.locator("[data-address]").getAttribute("data-address"),address);
  await other.close();
  await page.getByRole("button",{name:"Disconnect",exact:true}).first().click();
  await page.locator(".wallet-connect-button:visible").first().waitFor();
  await page.reload();
  await page.locator(".wallet-connect-button:visible").first().click();
  if(await page.locator('[data-wallet=pqc]').count())await page.locator('[data-wallet=pqc]').click();
  await password.fill("incorrect-password");
  await page.getByRole("button",{name:"Unlock",exact:true}).click();
  await page.getByRole("alert").waitFor();
  assert.equal(await account.count(),0);
  await password.fill(secret);
  await page.getByRole("button",{name:"Unlock",exact:true}).click();
  await menu();
  assert.equal(await account.getAttribute("data-address"),address);
  await page.locator(".modal-header button").click();
  assert.equal(await page.locator("[data-asset]").count(),6);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  const verifyHistory=async id=>{
    await page.goto(origin+"/activity");

    await page.locator(".native-activity-row").filter({has:page.locator(`code[title="${id}"]`)}).getByText("Confirmed",{exact:true}).waitFor();
    await menu();
    assert.equal(await account.getAttribute("data-address"),address);
  };
  return {page,verifyHistory,address};
}
async function refresh({page},symbol,expected) {
  await page.goto(origin+"/");
  await page.locator(".identity-trigger:visible").first().waitFor();
  await page.getByRole("button",{name:"Refresh"}).click();
  await page.waitForFunction(([symbol,expected]) =>
    document.querySelector('[data-asset="'+symbol+'"] > .asset-row-balance')?.textContent === expected,
    [symbol,expected]);
}
async function send({page},target,amount) {
  await page.goto(origin+"/send");
  await page.locator(".native-to").fill(target.address);
  await page.locator("#native-amount").fill(amount);
  const submitted = page.waitForResponse(r =>
    r.request().method() === "POST" && new URL(r.url()).pathname === "/v1/transactions");
  await page.locator(".send-page").getByRole("button",{name:"Send",exact:true}).click();
  await page.locator(".modal-body .action-button--primary").click();
  const {id:packetId} = await (await submitted).json();
  assert.match(packetId, /^[0-9a-f]{64}$/);
  console.log(JSON.stringify({amount,id:packetId}));
  await page.locator(`.global-notification--success,[role="alert"]`).first().waitFor({timeout:190000});
  const status = await page.locator(".global-notification strong").textContent();
  assert.equal(status, "Transaction confirmed");
  const id = await page.locator(".global-notification code").getAttribute("title");
  assert.equal(id,packetId);
  return id;
}
try {
  const a = await create(1100);
  const b = await create(390);
  console.log(JSON.stringify({a:a.address,b:b.address}));
  const page=await browser.newPage({viewport:{width:1100,height:900},locale:"en-US"});
  page.setDefaultTimeout(90000);
  await page.goto(origin+"/faucet");
  await page.getByPlaceholder("0x…").fill(a.address);
  const pending=page.waitForResponse(r=>r.url()===origin+"/v1/faucet");
  await page.getByRole("button",{name:"Claim DOT"}).click();
  const response=await pending;
  assert.equal(response.status(),202);
  const {id}=await response.json();
  console.log(JSON.stringify({claim:id}));
  await page.locator(".jam-faucet .native-receipt code").filter({hasText:id}).waitFor();
  await page.setViewportSize({width:390,height:900});
  await page.reload();
  await page.locator('[data-paid="true"]').waitFor({timeout:190000});
  assert.equal(await page.locator(".jam-faucet .native-receipt code").textContent(),id);
  const duplicate=await page.request.post(origin+"/v1/faucet",{data:{address:a.address}});
  assert.equal(duplicate.status(),429);
  assert.equal((await duplicate.json()).id,id);
  await page.screenshot({path:"claim.png",fullPage:true});
  await page.close();
  await refresh(a,"dot","100");
  await a.page.screenshot({path:"desktop.png",fullPage:true});
  const first = await send(a,b,"30");
  await refresh(b,"dot","30");
  await b.page.screenshot({path:"mobile.png",fullPage:true});
  const second = await send(b,a,"5");
  await refresh(a,"dot","75");
  const portfolioResponse=await a.page.request.post(origin+"/v1/query",
    {data:{query:"getPortfolio",addresses:[a.address,b.address]}});
  const state=await portfolioResponse.json();
  assert.equal(state.finalized,false);
  assert.deepEqual(state.rows.map(r=>r.value.dot),["750000000000","250000000000"]);
  await a.verifyHistory(first);
  await b.verifyHistory(second);
  console.log("PASS",JSON.stringify(state));
} finally {await browser.close();}

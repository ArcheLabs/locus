// Run against the disposable, seeded fork only.
import { chromium } from "playwright-core";
import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
const base="http://127.0.0.1:17879";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM});
try{
  const page=await browser.newPage({locale:"en-US",viewport:{width:1280,height:860}});
  page.setDefaultTimeout(45000);
  page.on("pageerror",e=>console.error(e.message));
  const click=selector=>page.locator(selector).first().click();
  const button=(name)=>page.getByRole("button",{name,exact:true}).first().click();
  const go=async path=>{await page.goto(base+path);await page.locator(".topbar .identity-trigger").waitFor();};
  await page.goto(base);
  await page.locator(".asset-row").first().waitFor();
  assert.equal(await page.locator(".asset-row").count(),6);
  await click(".topbar .wallet-connect-button");
  if(await page.locator('[data-wallet=pqc]').count())await page.locator('[data-wallet=pqc]').click();
  const password=randomBytes(22).toString("hex");
  for(const field of await page.locator("input[type=password]").all())await field.fill(password);
  await click(".jam-open");
  await goAfterCreation();
  async function goAfterCreation(){
    await page.locator(".topbar .identity-trigger").waitFor();
    await go("/faucet");
  }
  await click(".topbar .identity-trigger");
  const address=await page.locator("[data-address]").getAttribute("data-address");
  await click(".modal-header button");
  await page.fill(".jam-faucet input",address);
  await click(".jam-faucet button");
  await page.locator('[data-paid="true"]').waitFor({timeout:160000});
  const query=async (query,address)=> (await (await page.request.post(base+"/v1/query",{data:{query,addresses:[address]}})).json()).rows[0].value;
  const portfolio=()=>query("getPortfolio",address);
  const position=()=>query("getPositionMINI",address);
  assert.equal((await portfolio()).dot,"1000000000000");
  async function trade(value,action){
    await page.fill("#market-in",value);
    await click(".market > button.action-button--primary");
    await click(".modal-body .action-button--primary");
    await page.locator(".modal").waitFor({state:"hidden",timeout:180000});
    await page.locator('.global-notification--success').waitFor();
    assert.match(await page.locator(".global-notification strong").textContent(),/confirmed/);
    console.log(action,await page.locator(".global-notification code").getAttribute("title"),await portfolio());
  }
  await go("/swap");await trade("10","swap");
  const after=await portfolio();
  assert.equal(after.dot,"900000000000");
  assert.ok(BigInt(after.usdt)>0n);
  await go("/liquidity?view=mine");
  await button("Browse pools");
  assert.equal(await page.locator(".pool-entry").count(),5);
  await click("[data-pool=mini] .pool-actions button");
  assert.match(page.url(),/swap[?]pool=mini/);
  await click(".swap-direction");await trade("10","buy MINI");
  await go("/liquidity");
  await click("[data-pool=mini] .pool-actions button:last-child");
  await trade("10","add");
  const shares=BigInt((await position()).shares);
  assert.ok(shares>0n);
  await go("/liquidity?view=mine");
  await click("[data-pool=mini] .pool-actions button");
  await page.goBack();
  await page.locator("[data-pool=mini]").waitFor();
  assert.equal(await page.locator(".pool-entry").count(),1);
  await button("Manage");
  await button("Remove");await trade(String(Number(shares)/10000),"remove");
  assert.equal((await position()).shares,"0");
  await click(".pool-back");await button("Browse pools");
  await go("/swap");await click(".swap-direction");await trade("1","reverse");
  await go("/activity");
  assert.equal(await page.locator(".jam-history .native-activity-row").count(),5);
  const added=page.locator(".native-activity-row").nth(2);
  await added.locator(".activity-status").filter({hasText:"Confirmed"}).waitFor();
  assert.equal(await added.getByRole("button").count(),1);
  await click(".topbar .identity-trigger");await button("Disconnect");
  await page.locator(".topbar .wallet-connect-button").waitFor();
  await page.setViewportSize({width:390,height:844});
  for(const path of ["/","/send","/swap","/liquidity","/activity","/faucet"]){
    await page.goto(base+path);
    await page.waitForSelector(".app-shell");
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),path);
  }
  console.log("PASS");
}finally{await browser.close();}

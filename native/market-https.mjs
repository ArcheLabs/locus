import { chromium } from "playwright-core";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
const base=process.argv[2] ?? "https://locus-preview.minijam.xyz";
const {service,codeHash}=JSON.parse(readFileSync("deploy.json"));
const {issuer}=JSON.parse(readFileSync("src/catalog.json"));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM});
try{
  const page=await browser.newPage({locale:"en-US",viewport:{width:1280,height:860}});
  page.setDefaultTimeout(30000);
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.goto(base+"/");
  await page.locator(".asset-row").first().waitFor();
  assert.equal(await page.locator(".asset-row").count(),6);
  await page.locator(".search").fill("DOT");
  assert.equal(await page.locator(".asset-row").count(),1);
  await page.locator(".topbar .wallet-connect-button").click();
  if(await page.locator('[data-wallet=pqc]').count())await page.locator('[data-wallet=pqc]').click();
  await page.getByRole("button",{name:"Import wallet"}).click();
  await page.locator(".native-file").waitFor();
  await page.locator(".modal-header button").click();
  await page.locator(".pool-preview").getByRole("button",{name:"Swap",exact:true}).click();
  await page.locator("#market-in").waitFor();
  await page.goBack();
  await page.locator(".rail .drop-banner button").click();
  await page.locator(".jam-faucet input").waitFor();
  await page.goBack();
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({colorScheme:"dark"});
  await page.locator(".ledger").waitFor();
  await page.locator('html[data-theme="dark"]').waitFor();
  const fits=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth &&
    [...document.querySelectorAll(".main,.ledger,.market,.mobile-header,.assets-toolbar")].every(e=>e.scrollWidth<=e.clientWidth+1));
  assert.ok(await fits(),"mobile assets");
  const health=await page.evaluate(async()=>await (await fetch("/v1/health")).json());
  assert.ok(health.service===service && health.codeHash===codeHash && health.writable);
  for(const route of ["/swap","/liquidity","/liquidity/new","/send","/faucet","/activity"]){
    const result=await page.goto(base+route);
    assert.equal(result.status(),200);
    await page.locator(".app-shell").waitFor();
    if(route==="/liquidity"){
      await page.locator("[data-pool=dot] .pool-amounts").filter({hasText:"USDT"}).waitFor();
      assert.equal(await page.locator(".pool-entry").count(),5);
    }
    if(route==="/liquidity/new")await page.locator(".market-stats strong").first().filter({hasText:"USDT"}).waitFor();
    if(route==="/swap")await page.locator(".swap-rate").filter({hasText:"USDT"}).waitFor();
    assert.ok(await fits(),route);
    console.log(route,result.status());
  }
  const pool=await page.evaluate(async issuer=>(await (await fetch("/v1/query",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({query:"getPool",addresses:[issuer]})})).json()).rows[0].value,issuer);
  assert.deepEqual(errors,[]);
  console.log(pool,health,"PASS");
}finally{await browser.close();}

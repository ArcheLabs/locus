import {chromium} from "playwright-core";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const origin="http://127.0.0.1:17877";
const target=JSON.parse(readFileSync(process.argv[2],"utf8")).address;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM});
try {
  const page=await browser.newPage({viewport:{width:1100,height:900},locale:"en-US"});
  page.setDefaultTimeout(35000);
  await page.goto(origin);
  await page.getByRole("button",{name:"Faucet",exact:true}).click();
  const button=page.getByRole("button",{name:"Claim DOT"});
  assert.ok(await button.isDisabled());
  await page.getByPlaceholder("0x…").fill(target);
  await page.screenshot({path:"faucet.png",fullPage:true});
  const pending=page.waitForResponse(r=>r.url()===origin+"/v1/faucet");
  await button.click();
  const response=await pending;
  const result=await response.json();
  console.log(JSON.stringify(result));
  assert.equal(response.status(),202);
  await page.setViewportSize({width:390,height:900});
  await page.reload();
  await page.locator('[data-paid="true"]').waitFor({timeout:190000});
  assert.equal(await page.getByPlaceholder("0x…").inputValue(),target);
  assert.equal(await page.locator(".native-receipt code").textContent(),result.id);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.screenshot({path:"faucet-paid.png",fullPage:true});
  const duplicate=await page.request.post(origin+"/v1/faucet",{data:{address:target}});
  assert.equal(duplicate.status(),429);
  assert.equal((await duplicate.json()).id,result.id);
  console.log("PASS");
} finally {await browser.close();}

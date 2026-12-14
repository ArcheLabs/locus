// Inject disposable wallet implementations only into the isolated staging origin.
import {chromium} from "playwright-core";
import {createRequire} from "node:module";
import {randomBytes} from "node:crypto";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
const require=createRequire(resolve(process.argv[2],"web/package.json"));
const {privateKeyToAccount}=require("viem/accounts");
const {cryptoWaitReady,encodeAddress,sr25519PairFromSeed,sr25519Sign,ed25519PairFromSeed,ed25519Sign,base58Encode}=require("@polkadot/util-crypto");
const hex=bytes=>"0x"+Buffer.from(bytes).toString("hex");
const {issuer}=JSON.parse(readFileSync("src/catalog.json"));
const origin="http://127.0.0.1:17879";
await cryptoWaitReady();
const evm=privateKeyToAccount(hex(randomBytes(32)));
const sr=sr25519PairFromSeed(randomBytes(32));
const ed=ed25519PairFromSeed(randomBytes(32));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM});
try{
for(const kind of process.argv.slice(3)){
  const page=await browser.newPage({locale:"en-US"});
  page.setDefaultTimeout(45000);
  page.on("pageerror",e=>console.error(e.message.slice(0,180)));
  await page.exposeFunction("evmSign",data=>evm.signTypedData(JSON.parse(data)));
  await page.exposeFunction("srSign",data=>hex(sr25519Sign(Buffer.from(data.slice(2),"hex"),sr)));
  await page.exposeFunction("edSign",data=>[...ed25519Sign(Uint8Array.from(data),ed)]);
  await page.addInitScript(({origin,addr,ss58,key,sol})=>{
    if(location.origin!==origin)return;
    window.ethereum={
      on:(name,cb)=>{if(name==="accountsChanged")window.change=cb;},removeListener:()=>{},
      request:async({method,params})=>method==="eth_signTypedData_v4"?window.evmSign(params[1]):[addr]
    };
    const list=[{address:ss58,name:"Extension test",type:"sr25519"}];
    window.injectedWeb3={test:{version:"1",enable:async()=>({
      accounts:{get:async()=>list,subscribe:cb=>{cb(list);return ()=>{};}},
      signer:{signRaw:async({data})=>({signature:await window.srSign(data)})}
    })}};
    const account={address:sol,publicKey:Uint8Array.from(key),chains:["solana:mainnet"],features:["solana:signMessage"]};
    const wallet={version:"1.0.0",name:"Example",accounts:[account],chains:account.chains,
      features:{"solana:signMessage":{version:"1.0.0",signMessage:async({message})=>[
        {signedMessage:message,signature:Uint8Array.from(await window.edSign([...message]))}
      ]}}};
    window.addEventListener("wallet-standard:app-ready",e=>e.detail.register(wallet));
  },{origin,addr:evm.address,ss58:encodeAddress(sr.publicKey),key:[...ed.publicKey],sol:base58Encode(ed.publicKey)});
  await page.goto(origin);
  const click=s=>page.locator(s).first().click();
  await click(".topbar .wallet-connect-button");
  await click('[data-wallet="'+kind+'"]');
  if(kind==="polkadot")await page.getByText("Extension test").click();
  await click(".topbar .identity-trigger");
  const address=await page.locator("[data-address]").getAttribute("data-address");
  assert.equal(address.slice(2,4),{solana:"00",evm:"03",polkadot:"04"}[kind]);
  assert.equal(await page.getByText("Back up wallet").count(),0);
  console.log(kind,"connected");
  await page.goto(origin+"/faucet");
  await page.locator(".topbar .identity-trigger").waitFor();
  await page.fill(".jam-faucet input",address);
  await click(".jam-faucet button");
  await page.locator('[data-paid="true"]').waitFor({timeout:150000});
  await page.goto(origin+"/send");
  await page.fill(".native-to",issuer);
  await page.fill("#native-amount","1");
  await click(".send-page .action-button--primary");
  await click(".modal-body .action-button--primary");
  await page.locator(".modal").waitFor({state:"hidden",timeout:180000});
  const status=await page.locator('[role=alert],.global-notification').first().innerText();
  assert.match(status,/Transaction confirmed/);
  console.log(kind,status);
  if(kind==="evm")await page.evaluate(()=>window.change([]));
  else{
    await click(".topbar .identity-trigger");
    await page.getByRole("button",{name:"Disconnect"}).click();
  }
  await page.locator(".topbar .wallet-connect-button").waitFor();
  await page.close();
}
}finally{await browser.close();}

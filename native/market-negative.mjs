// Disposable fork only. Signed adverse quotes must consume no assets.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
const {nativeGateway,nativeWallet}=await import(resolve(process.argv[2],"packages/client/dist/native.js"));
const read=path=>JSON.parse(readFileSync(path));
const {issuer}=read("src/catalog.json");
const {service,codeHash}=read("deploy.json");
const url="http://127.0.0.1:17879";
const gateway=nativeGateway(url,service,codeHash,true);
const abi=read("art/native.abi.json");
const wallet=nativeWallet(randomBytes(32),"ed25519","dual-v1");
async function wait(tx){
  for(let i=0;i<120 && tx.state==="queued";i++){
    await delay(1000);
    tx=await gateway.status(tx.id);
  }
  assert.equal(tx.state,"committed");
  return tx;
}
const query=async(name,address=wallet.address)=>(await gateway.query(name,[address])).rows[0].value;
const snapshot=async()=>Promise.all([query("getPortfolio"),query("getPool",issuer),query("getPosition")]);
try {
  const claim=await fetch(url+"/v1/faucet",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({address:wallet.address})});
  assert.equal(claim.status,202);
  assert.ok((await wait(await claim.json())).wroteState);
  let nonce=0n;
  for(const [name,args] of [
    ["swap",{direction:0n,amount:10000n,minimum:999999999n}],
    ["swap",{direction:1n,amount:10000n,minimum:1n}],
    ["removeLiquidity",{shares:100n,minDot:0n,minUsdt:0n}],
    ["addLiquidity",{shares:100n,maxDot:10000n,maxUsdt:10000n}],
    ["seedPool",{}],
  ]){
    const before=await snapshot();
    const tx=await wait(await gateway.submit(name,args,wallet.sign(abi,service,nonce++,name,args)));
    assert.equal(tx.wroteState,false);
    assert.deepEqual(await snapshot(),before);
    console.log(name,tx.id,"unchanged");
  }
} finally {wallet.lock();}

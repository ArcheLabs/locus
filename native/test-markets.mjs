// Only on the disposable stage, after saving the pristine seeded checkpoint.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {randomBytes} from "node:crypto";
import {resolve} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
const {nativeGateway,nativeWallet}=await import(resolve(process.argv[2],"packages/client/dist/native.js"));
const read=f=>JSON.parse(readFileSync(f));
const {service,codeHash}=read("deploy.json"),abi=read("art/native.abi.json");
const {issuer,assets}=read("src/catalog.json");
const url="http://127.0.0.1:17879";
const api=nativeGateway(url,service,codeHash,true);
const wallet=nativeWallet(randomBytes(32),"ed25519","dual-v1");
const bases=assets.filter(a=>a.key!=="usdt");
const pools=async()=> (await api.query("getPool",bases.map(a=>a.key==="dot"?issuer:a.assetId))).rows.map(r=>r.value);
const user=async query=>(await api.query(query,[wallet.address])).rows[0].value;
const value=async()=>user("getPortfolio");
async function wait(tx){
  for(let n=0;n<150 && tx.state==="queued";n++){await delay(500);tx=await api.status(tx.id);}
  assert.equal(tx.state,"committed");
  return tx;
}
let nonce=0n;
async function send(name,args,expected=true){
  const packet=wallet.sign(abi,service,nonce++,name,args);
  const result=await wait(await api.submit(name,args,packet));
  assert.equal(result.wroteState,expected,name);
  console.log(name,result.id,expected?"applied":"unchanged");
}
try{
 const claim=await fetch(url+"/v1/faucet",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({address:wallet.address})});
 assert.equal(claim.status,202);
 assert.ok((await wait(await claim.json())).wroteState);
 await send("seedMarkets",{},false);
 await send("swap",{direction:0n,amount:500000n,minimum:1n});
 for(const [i,a] of bases.entries()){
   if(i===0)continue;
   const before=await pools(), start=await value();
   const scale=10n**BigInt(a.decimals-4);
   const query="getPosition"+a.symbol;
   await send("swap"+a.symbol,{direction:1n,amount:200000n,minimum:1n});
   const after=await value();
   assert.equal(BigInt(after.usdt),BigInt(start.usdt)-20000000n);
   assert.ok(BigInt(after[a.key])>0n);
   await send("addLiquidity"+a.symbol,{shares:10000n,maxDot:BigInt(after[a.key])/scale,maxUsdt:100000n});
   assert.equal((await user(query)).shares,"10000");
   await send("removeLiquidity"+a.symbol,{shares:10001n,minDot:0n,minUsdt:0n},false);
   await send("removeLiquidity"+a.symbol,{shares:10000n,minDot:1n,minUsdt:1n});
   assert.equal((await user(query)).shares,"0");
   await send("swap"+a.symbol,{direction:0n,amount:BigInt((await value())[a.key])/scale,minimum:1n});
   const end=await value(),final=await pools();
   for(const [j,b] of bases.entries()){
     if(i!==j){assert.deepEqual(final[j],before[j]);assert.equal(start[b.key],end[b.key]);}
   }
   assert.equal(BigInt(final[i].x)*scale+BigInt(end[a.key]),BigInt(before[i].x)*scale+BigInt(start[a.key]));
   assert.equal(BigInt(final[i].y)*100n+BigInt(end.usdt),BigInt(before[i].y)*100n+BigInt(start.usdt));
   assert.equal(final[i].supply,before[i].supply);
   assert.ok(BigInt(final[i].x)*BigInt(final[i].y)>=BigInt(before[i].x)*BigInt(before[i].y));
 }
 console.log("PASS");
}finally{wallet.lock();}

// Run only from the protected deployment directory. Never transmit issuer keys.
import {readFileSync, writeFileSync, existsSync} from "node:fs";
import {allocation} from "./pool.mjs";
import {resolve} from "node:path";
import assert from "node:assert/strict";
import {setTimeout as sleep} from "node:timers/promises";
const {nativeGateway,nativeWallet,nativeTransactionId}=await import(resolve(process.argv[2],"packages/client/dist/native.js"));
const read=file=>JSON.parse(readFileSync(file));
const {service,codeHash,confirmation}=read("deploy.json");
assert.equal(confirmation,"local");
const gateway=nativeGateway("http://127.0.0.1:17879",service,codeHash,true);
const abi=read("art/native.abi.json");
assert.deepEqual((await gateway.service()).abi,abi);
const {issuer,assets}=read("src/catalog.json");
const faucet=read("faucet-id.json").address;
const {seed,kind,profile}=read(process.argv[3]);
const wallet=nativeWallet(Buffer.from(seed,"hex"),kind,profile);
assert.equal(wallet.address,issuer);
const portfolio=async()=> (await gateway.query("getPortfolio",[issuer,faucet])).rows;
async function send(name,nonce,args){
  const path=name+".packet.json";
  if(!existsSync(path)){
    assert.equal((await portfolio())[0].nonce,String(nonce));
    const packet=wallet.sign(abi,service,BigInt(nonce),name,args);
    writeFileSync(path,JSON.stringify({packet:Buffer.from(packet).toString("hex"),args}),{flag:"wx",mode:0o600});
  }
  const stored=read(path);
  assert.deepEqual(stored.args,args);
  const packet=Buffer.from(stored.packet,"hex");
  const id=nativeTransactionId(packet);
  let result=await gateway.submit(name,args,packet);
  for(let i=0;result.state==="queued" && i<150;i++){
    await sleep(1000);
    result=await gateway.status(id);
  }
  assert.equal(result.state,"committed");
  assert.equal(result.wroteState,true);
  assert.equal(result.signer,issuer);
  assert.equal(result.nonce,String(nonce));
  if(!existsSync(name+".json"))writeFileSync(name+".json",JSON.stringify(result),{flag:"wx"});
  assert.deepEqual(result,read(name+".json"));
  console.log(JSON.stringify(result));
}
try {
  const [owner]=await portfolio();
  if(process.argv.includes("--markets")){
    const markets=assets.filter(a=>Object.hasOwn(allocation,a.key));
    assert.equal(markets.length,4);
    const query=async()=> (await gateway.query("getPool",[issuer,...markets.map(a=>a.assetId)])).rows.map(r=>r.value);
    const [dot,...empty]=await query();
    assert.ok(dot && empty.every(v=>v===null));
    await send("seedMarkets",owner.nonce,{});
    const [original,...seeded]=await query();
    assert.deepEqual(original,dot);
    const [after]=await portfolio();
    const expected={...owner.value};
    expected.usdt=String(BigInt(expected.usdt)-20000n*10n**6n);
    for(const [i,a] of markets.entries()){
      const units=BigInt(allocation[a.key]);
      expected[a.key]=String(BigInt(expected[a.key])-units*10n**BigInt(a.decimals));
      assert.deepEqual(seeded[i],{x:String(units*10000n),y:"50000000",supply:"10000000"});
      assert.deepEqual((await gateway.query("getPosition"+a.symbol,[issuer])).rows[0].value,{shares:"10000000"});
    }
    assert.deepEqual(after.value,expected);
    console.log("Verified",original,seeded);
  }else{
  const pool=async()=> (await gateway.query("getPool",[issuer])).rows[0].value;
  assert.equal(await pool(),null);
  await send("seedPool",owner.nonce,{});
  assert.deepEqual(await pool(),{x:"10000000",y:"50000000",supply:"10000000"});
  const [after]=await portfolio();
  assert.equal(BigInt(owner.value.dot)-BigInt(after.value.dot),1000n*10n**10n);
  assert.equal(BigInt(owner.value.usdt)-BigInt(after.value.usdt),5000n*10n**6n);
  assert.deepEqual((await gateway.query("getPosition",[issuer])).rows[0].value,{shares:"10000000"});
  }
} finally { wallet.lock(); }

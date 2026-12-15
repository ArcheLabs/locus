// Run only from the protected deployment directory. Never transmit issuer keys.
import {readFileSync, writeFileSync, existsSync} from "node:fs";
import {resolve} from "node:path";
import assert from "node:assert/strict";
import {setTimeout as sleep} from "node:timers/promises";
const {nativeGateway,nativeWallet,nativeTransactionId}=await import(resolve(process.argv[2],"packages/client/dist/native.js"));
const read=file=>JSON.parse(readFileSync(file));
const {service,codeHash,confirmation}=read("deploy.json");
assert.equal(confirmation,"local");
const gateway=nativeGateway("http://127.0.0.1:17878",service,codeHash,true);
const abi=read("art/native.abi.json");
assert.deepEqual((await gateway.service()).abi,abi);
const {issuer,assets}=read("src/catalog.json");
const faucet=read("faucet-id.json").address;
const {seed,kind,profile}=read("issuer");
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
  await send("initialize",0,{});
  const word=s=>"0x"+Buffer.from(s).toString("hex").padEnd(64,"0");
  const rows=(await gateway.query("getAsset",assets.map(a=>a.assetId))).rows;
  assert.equal(rows.length,6);
  for(const [i,a] of assets.entries()){
    assert.equal(rows[i].address,a.assetId);
    assert.deepEqual(rows[i].value,{issuer,symbol:word(a.symbol),name:word(a.name),
      decimals:String(a.decimals),totalSupply:a.totalSupply});
  }
  const dot=assets.find(a=>a.key==="dot");
  const amount=1000n*10n**BigInt(dot.decimals);
  await send("transfer",1,{assetId:dot.assetId,to:faucet,amount:String(amount)});
  const [owner,pool]=await portfolio();
  for(const a of assets){
    const funded=a.key==="dot"?amount:0n;
    assert.equal(BigInt(owner.value[a.key]),BigInt(a.totalSupply)-funded);
    if(pool.nonce==="0")assert.equal(BigInt(pool.value[a.key]),funded);
  }
  console.log("Verified",assets.map(a=>a.symbol).join(" "),pool.value.dot);
} finally {wallet.lock();}

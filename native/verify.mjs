// Read-only checks against the host loopback gateway.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = file => JSON.parse(readFileSync(file,"utf8"));
const {service,codeHash} = read("deploy.json");
const {issuer,assets} = read("src/catalog.json");
const api = "http://127.0.0.1:17877/v1/";
async function get(path,body) {
  const response = await fetch(api+path, body ? {
    method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body),
  } : {});
  assert.ok(response.ok, path+" HTTP "+response.status);
  const result = await response.json();
  assert.equal(result.service, service);
  assert.equal(result.codeHash, codeHash);
  return result;
}
const metadata = await get("query",{query:"getAsset",addresses:assets.map(a=>a.assetId)});
const decode = hex => Buffer.from(hex.slice(2),"hex").toString("utf8").replace(/\0+$/,"");
assert.equal(metadata.rows.length,6);
for (const [i,a] of assets.entries()) {
  const {address,value} = metadata.rows[i];
  assert.equal(address,a.assetId);
  assert.equal(value.issuer,issuer);
  assert.equal(decode(value.name),a.name);
  assert.equal(decode(value.symbol),a.symbol);
  assert.equal(value.decimals,String(a.decimals));
  assert.equal(value.totalSupply,a.totalSupply);
}
const init = read("init.json");
const receipt = await get("transactions/"+init.id);
assert.equal(receipt.signer,issuer);
assert.equal(receipt.wroteState,true);
assert.equal(receipt.accumulatedSlot,init.accumulatedSlot);
const faucet = process.argv.includes("--faucet");
const logs = process.argv.slice(2).filter(x=>x!=="--faucet");
const pairs = logs.filter(log => !log.endsWith(".json"));
const singles = logs.filter(log => log.endsWith(".json"));
const addresses = [issuer];
for (const log of pairs) {
  const events = readFileSync(log,"utf8").split("\n").filter(x=>x.startsWith("{")).map(x=>JSON.parse(x));
  const [{a,b},funding,send,back] = events;
  addresses.push(a,b);
  for (const [event,signer] of [[funding,issuer],[send,a],[back,b]]) {
    const r = await get("transactions/"+event.id);
    assert.equal(r.id,event.id);
    assert.equal(r.signer,signer);
    assert.equal(r.state,"finalized");
    assert.equal(r.wroteState,true);
    console.log(JSON.stringify(r));
  }
}
for (const log of singles) {
  const {recipient,receipt}=read(log);
  const r = await get("transactions/"+receipt.id);
  assert.equal(r.id,receipt.id);
  assert.equal(r.signer,issuer);
  assert.equal(r.state,"finalized");
  assert.equal(r.wroteState,true);
  addresses.push(recipient);
  console.log(JSON.stringify(r));
}
if(faucet) {
  const sender=read("faucet-id.json").address;
  const target=read("claim-id.json").address;
  for(const [file,owner] of [["faucet-fund.json",issuer],["claim-receipt.json",sender]]) {
    const tx=read(file);
    const r=await get("transactions/"+tx.id);
    assert.equal(r.id,tx.id);
    assert.equal(r.signer,owner);
    assert.equal(r.wroteState,true);
    assert.equal(r.state,"finalized");
    assert.equal(r.accumulatedSlot,tx.accumulatedSlot);
    console.log(JSON.stringify(r));
  }
  addresses.push(sender,target);
}
assert.equal(new Set(addresses).size,addresses.length);
const portfolio = await get("query",{query:"getPortfolio",addresses});
assert.deepEqual(portfolio.rows.map(row=>row.address),addresses);
for (const asset of assets) {
  const sum = portfolio.rows.reduce((n,row)=>n+BigInt(row.value[asset.key]),0n);
  assert.equal(sum,BigInt(asset.totalSupply),asset.symbol);
  const unit = asset.key==="dot" ? 10n**BigInt(asset.decimals) : 0n;
  for (let i=1+pairs.length*2; i<1+pairs.length*2+singles.length; i++) {
    assert.equal(BigInt(portfolio.rows[i].value[asset.key]),100n*unit);
  }
  if(faucet) {
    assert.equal(BigInt(portfolio.rows.at(-2).value[asset.key]),900n*unit);
    assert.equal(BigInt(portfolio.rows.at(-1).value[asset.key]),100n*unit);
  }
  for (let i=1; i<=pairs.length*2; i+=2) {
    assert.equal(BigInt(portfolio.rows[i].value[asset.key]),75n*unit);
    assert.equal(BigInt(portfolio.rows[i+1].value[asset.key]),25n*unit);
  }
}
console.log(JSON.stringify(portfolio));

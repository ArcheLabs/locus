// Run only against the disposable fork on port 17879.
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {randomBytes} from "node:crypto";
import {setTimeout as delay} from "node:timers/promises";
import assert from "node:assert/strict";
const require=createRequire(new URL("../web/package.json",import.meta.url));
const {cryptoWaitReady,sr25519PairFromSeed,sr25519Sign,ed25519PairFromSeed,ed25519Sign}=require("@polkadot/util-crypto");
const {privateKeyToAccount}=require("viem/accounts");
const hex=b=>"0x"+Buffer.from(b).toString("hex");
const {nativeGateway,nativeBrowserWallet}=await import(resolve(process.argv[2],"packages/client/dist/native.js"));
const read=f=>JSON.parse(readFileSync(f));
const {service,codeHash}=read("deploy.json");
const {issuer,assets}=read("src/catalog.json");
const abi=read("art/native.abi.json");
const url="http://127.0.0.1:17879";
const api=nativeGateway(url,service,codeHash,true);
await cryptoWaitReady();
const evm=privateKeyToAccount(hex(randomBytes(32)));
const sr=sr25519PairFromSeed(randomBytes(32));
const ed=ed25519PairFromSeed(randomBytes(32));
const raw=async tx=>{
  for(let i=0;i<130 && tx.state==="queued";i++){await delay(1000);tx=await api.status(tx.id)}
  return tx;
};
for(const [kind,key,sign] of [
  ["evm",Buffer.from(evm.address.slice(2),"hex"),async(m,d)=>Buffer.from((await evm.signTypedData({
    domain:{name:"JamScript",version:"1",salt:hex(d)},primaryType:"JamScriptAction",
    types:{JamScriptAction:[{name:"commitment",type:"bytes32"}]},message:{commitment:hex(m)}
  })).slice(2),"hex")],
  ["polkadot",sr.publicKey,async m=>Uint8Array.of(1,...sr25519Sign(m,sr))],
  ["solana",ed.publicKey,async m=>ed25519Sign(m,ed)]
]){
  const wallet=nativeBrowserWallet(kind,key,sign);
  const claim=await fetch(url+"/v1/faucet",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({address:wallet.address})});
  assert.equal(claim.status,202);
  const paid=await raw(await claim.json());console.log(kind,paid.state,paid.wroteState);assert.ok(paid.wroteState);
  const args={assetId:assets[0].assetId,to:issuer,amount:10000000000n};
  const packet=await wallet.sign(abi,service,0n,"transfer",args);
  const invalid=packet.slice();invalid[2+key.length]^=1;
  const bad=await raw(await api.submit("transfer",args,invalid));
  assert.equal(bad.state,"rejected");
  const good=await raw(await api.submit("transfer",args,packet));
  console.log(kind,bad.state,good.state,good.id);
  assert.ok(good.wroteState);
  const [row]=(await api.query("getPortfolio",[wallet.address])).rows;
  assert.equal(row.nonce,"1");assert.equal(row.value.dot,"990000000000");
  wallet.lock();
}

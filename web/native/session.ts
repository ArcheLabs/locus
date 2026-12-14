import { createStore, get, update } from "idb-keyval";
import { nativeWallet } from "@jamscript/client/native";

const tab = "locus.native.tab.v1";
const store = createStore("locus-native-session-v1","keys");
export const localKind = "ml-dsa-65";
export const vaultKey = "locus.jam.wallet.ml-dsa-65.v1";
export const legacyKey = "locus.jam.wallet.v1";

// Leave older encrypted records intact, including unsupported wallets.
export function localRecord(){
  for(const key of [vaultKey,legacyKey]){
    const raw=localStorage.getItem(key);
    if(!raw)continue;
    try { if(JSON.parse(raw)?.kind===localKind)return raw; }
    catch { /* A malformed legacy record cannot resume a session. */ }
  }
  return null;
}
const context = (scope:string,record:string) => new TextEncoder().encode(JSON.stringify([scope,record]));
export function disconnect(){ sessionStorage.removeItem(tab); }

export async function remember(seed:Uint8Array, scope:string, record:string){
  let key = await get<CryptoKey>(tab,store);
  if(!key){
    const next = await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
    await update<CryptoKey>(tab,current=>current??next,store);
    key=await get<CryptoKey>(tab,store);
  }
  if(!key) throw Error("session");
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const bytes=Uint8Array.from(seed);
  try {
    const data=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:context(scope,record)},key,bytes);
    sessionStorage.setItem(tab,JSON.stringify({iv:[...iv],data:[...new Uint8Array(data)]}));
  } finally { bytes.fill(0); }
}

export async function resume(scope:string,record:string|null){
  const saved=sessionStorage.getItem(tab);
  if(!saved) return;
  if(!record){disconnect();return;}
  const {kind,address}=JSON.parse(record);
  if(kind!==localKind) throw Error("session");
  const {iv,data}=JSON.parse(saved);
  const key=await get<CryptoKey>(tab,store);
  if(!key) throw Error("session");
  const seed=new Uint8Array(await crypto.subtle.decrypt({
    name:"AES-GCM",iv:Uint8Array.from(iv),additionalData:context(scope,record)
  },key,Uint8Array.from(data)));
  try {
    const wallet=nativeWallet(seed,localKind,"dual-v1");
    if(wallet.address!==address || saved!==sessionStorage.getItem(tab)){wallet.lock();return;}
    return wallet;
  } finally {seed.fill(0);}
}

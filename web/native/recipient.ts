import {base58Decode, decodeAddress} from "@polkadot/util-crypto";
import {hexToBytes, isAddress} from "viem";
import {nativeBrowserWallet} from "@jamscript/client/native";

function externalRecipient(kind:"evm"|"polkadot"|"solana",key:Uint8Array){
  const wallet=nativeBrowserWallet(kind,key,async()=>{throw Error("Recipient is read-only");});
  return {address:wallet.address,kind};
}

export function resolveNativeRecipient(value:string,browserEnabled:boolean){
  if(!value || value.length>66)return;
  try{
    if(/^0x/i.test(value)){
      if(/^0x[0-9a-f]{64}$/i.test(value)){
        const address=value.toLowerCase();
        if(/^0x..0{62}$/.test(address))return;
        if(/^0x(00|05)/.test(address) || (browserEnabled && /^0x(03|04)/.test(address))){
          return {address,kind:"native" as const};
        }
        return;
      }
      if(browserEnabled && isAddress(value))return externalRecipient("evm",hexToBytes(value));
      return;
    }
    if(!browserEnabled)return;
    const bytes=base58Decode(value);
    if(bytes.length===32)return externalRecipient("solana",bytes);
    return externalRecipient("polkadot",decodeAddress(value));
  }catch{
    return;
  }
}

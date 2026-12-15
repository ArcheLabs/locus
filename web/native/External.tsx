import {StatusPanel} from "./StatusPanel.js";
import {useState} from "react";
import {web3FromAddress} from "@polkadot/extension-dapp";
import {cryptoWaitReady,ed25519Verify} from "@polkadot/util-crypto";
import {hexToBytes,toHex,verifyTypedData,type Hex} from "viem";
import {nativeBrowserWallet} from "@jamscript/client/native";
import {
  connectBrowserSession, listBrowserAccounts, restoreBrowserSession, signSolanaMessage,
  type BrowserAccountOption,
} from "../src/session/connectors.js";
import {verifyWalletSignature} from "../src/session/polkadotSession.js";
import type {LocusWebSession} from "../src/session/types.js";
import {IdentityOption} from "../src/components/IdentityOption.js";
import {ArrowLeft} from "lucide-react";
import {useI18n} from "../src/i18n/I18nProvider.js";
import {Vault,type Wallet} from "./Vault.js";

export type BrowserKind = "evm"|"polkadot"|"solana";
export const names={evm:"EVM",polkadot:"Polkadot",solana:"Solana"};
export const externalKey="locus.native.external.v1";

async function authorize(session:LocusWebSession,message:Uint8Array,domain:Uint8Array){
  if(session.kind==="evm"){
    const provider=(window as Window & {ethereum?:{request:(args:{method:string;params?:unknown[]})=>Promise<unknown>}}).ethereum;
    if(!provider)throw Error("Disconnected");
    const accounts=await provider.request({method:"eth_accounts"});
    const address=session.address as Hex;
    if(!Array.isArray(accounts) || !accounts.some(a=>String(a).toLowerCase()===address.toLowerCase()))throw Error("Account changed");
    const data={
      primaryType:"JamScriptAction" as const,
      domain:{name:"JamScript",version:"1",salt:toHex(domain)},
      message:{commitment:toHex(message)},
      types:{JamScriptAction:[{name:"commitment",type:"bytes32"}]},
    };
    const typed={...data,types:{...data.types,EIP712Domain:[
      {name:"name",type:"string"},{name:"version",type:"string"},{name:"salt",type:"bytes32"}
    ]}};
    const signature=await provider.request({method:"eth_signTypedData_v4",params:[address,JSON.stringify(typed)]});
    if(typeof signature!=="string" || !/^0x[0-9a-f]{130}$/i.test(signature) ||
       !await verifyTypedData({...data,address,signature:signature as Hex}))throw Error("Wrong signer");
    return hexToBytes(signature as Hex);
  }
  const pk=session.controller.public;
  if(session.kind==="polkadot"){
    const {signer}=await web3FromAddress(session.address);
    if(!signer.signRaw)throw Error("signRaw unavailable");
    await cryptoWaitReady();
    const {signature}=await signer.signRaw({address:session.address,type:"bytes",data:toHex(message)});
    const bytes=hexToBytes(signature as Hex);
    const result=verifyWalletSignature(message,bytes,pk) ??
      (bytes[0]<=2?verifyWalletSignature(message,bytes.slice(1),pk):null);
    if(!result)throw Error("Wrong signer");
    return Uint8Array.of({ed25519:0,sr25519:1,ecdsa:2}[result.scheme],...result.signature);
  }
  const signature=await signSolanaMessage(session,message);
  if(!ed25519Verify(message,signature,pk))throw Error("Wrong signer");
  return signature;
}

function adapt(session:LocusWebSession){
  const kind=session.kind;
  if(kind!=="polkadot" && kind!=="evm" && kind!=="solana")throw Error("Unsupported account");
  const wallet=nativeBrowserWallet(kind,session.controller.public,(m,d)=>authorize(session,m,d));
  return {...wallet,session,kind};
}
export type ExternalWallet=ReturnType<typeof adapt>;

export async function restoreExternal(scope:string){
  const raw=sessionStorage.getItem(externalKey);
  if(!raw)return;
  const saved=JSON.parse(raw);
  if(saved.scope!==scope || !Object.hasOwn(names,saved.kind))throw Error("Invalid session");
  const session=await restoreBrowserSession(saved.kind,saved.id);
  const wallet=adapt(session);
  if(wallet.address!==saved.address || sessionStorage.getItem(externalKey)!==raw)throw Error("Changed account");
  return wallet;
}

export function WalletPicker({scope,open,pending,enabled}:{
  scope:string;open:(wallet:Wallet|ExternalWallet)=>void;pending:(value:boolean)=>void;enabled:boolean;
}){
  const {language}=useI18n();
  const tr=(en:string,zh:string)=>language==="zh-Hans"?zh:en;
  const [local,setLocal]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [picker,choose]=useState<{kind:BrowserKind;accounts:BrowserAccountOption[]}>();
  async function connect(kind:BrowserKind,id?:string){
    setBusy(true);pending(true);setError("");
    try{
      if(!id){
        const accounts=await listBrowserAccounts(kind);
        if(!accounts.length)throw Error("No accounts");
        if(accounts.length>1 || kind==="polkadot"){choose({kind,accounts});return;}
        id=accounts[0].id;
      }
      const session=kind==="evm"?await restoreBrowserSession(kind,id):await connectBrowserSession(kind,id);
      const wallet=adapt(session);
      sessionStorage.setItem(externalKey,JSON.stringify({scope,kind,id:session.connectionId,address:wallet.address}));
      open(wallet);
    }catch{
      setError(names[kind]+tr(" connection failed. Check the extension, unlock it and approve this site."," 连接未完成。请安装或解锁钱包，并允许本站访问。"));
    }finally{setBusy(false);pending(false);}
  }
  const back=<button type="button" className="wallet-picker-back" disabled={busy}
    onClick={()=>{setLocal(false);choose(undefined);setError("");}}>
    <ArrowLeft size={16} aria-hidden="true"/>{tr("Back","返回")}
  </button>;
  if(local || !enabled)return <>{enabled && back}<Vault scope={scope} open={open} pending={v=>{setBusy(v);pending(v);}}/></>;
  const choices=[
    ["polkadot","Polkadot",tr("Choose an extension account","选择浏览器扩展账户")],
    ["evm",tr("EVM wallet","EVM 钱包"),tr("Connect an injected wallet","连接浏览器钱包")],
    ["solana",tr("Solana wallet","Solana 钱包"),"Wallet Standard"],
    ["pqc",tr("Local wallet","本地钱包"),"PQC (ML-DSA-65)"],
  ] as const;
  return <div className="connect-options">
    {picker?<>{back}{picker.accounts.map(a=><button className="identity-option-row identity-option-row--comfortable"
      key={a.id} disabled={busy} onClick={()=>connect(picker.kind,a.id)}>
      <IdentityOption kind={picker.kind} title={a.label} description={a.description+" · "+a.id.slice(-8)} variant="comfortable" trailing="arrow"/>
    </button>)}</>:choices.map(([kind,title,description])=><button key={kind} data-wallet={kind}
      className="identity-option-row identity-option-row--comfortable" disabled={busy}
      onClick={()=>kind==="pqc"?setLocal(true):connect(kind)}>
      <IdentityOption kind={kind} title={title} description={description} variant="comfortable" trailing="arrow"/>
    </button>)}
    {busy && <StatusPanel tone="info">{tr("Waiting for wallet…","等待钱包确认…")}</StatusPanel>}
    {error && <StatusPanel tone="error">{error}</StatusPanel>}
  </div>;
}

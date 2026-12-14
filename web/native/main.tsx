import {Pools,suffix} from "./Pools.js";
import {type Pool} from "./Market.js";
import {disconnect,resume} from "./session.js";
import {Modal} from "../src/components/Modal.js";
import {ResponsiveSelect} from "../src/components/ResponsiveSelect.js";
import {Search,ArrowRight,ChevronRight,Droplet,Wallet as WalletIcon,Download,Unplug} from "lucide-react";
import { useEffect, useState, useRef } from "react";
import { Sidebar } from "../src/components/Sidebar.js";
import { MobileNavigation } from "../src/components/MobileNavigation.js";
import { routeFromPath, pathForRoute, type AppRoute } from "../src/navigation/routes.js";
import {WalletPicker,externalKey,names,restoreExternal,type ExternalWallet} from "./External.js";
import {watchBrowserSession} from "../src/session/connectors.js";
import {IdentityIcon} from "../src/components/IdentityIcon.js";
import { vaultKey,legacyKey,localRecord } from "./session.js";
import { Faucet } from "./Faucet.js";
import { nativeTransactionId, nativeGateway, nativeWallet, type NativeAbi, type NativeStatus } from "@jamscript/client/native";
import { formatUnits, parseUnits } from "../../sdk/src/amount.js";
import { useI18n } from "../src/i18n/I18nProvider.js";
import { AssetIcon } from "../src/components/AssetIcon.js";
import { AssetAmountInput } from "../src/components/AssetAmountInput.js";
import { ActionButton } from "../src/components/ActionButton.js";
import { Copy, RefreshCw, ShieldCheck, ArrowUpRight } from "lucide-react";
import "../src/styles/tokens.css";
import "../src/styles.css";
import "../src/styles/responsive.css";
import "./native.css";
import "./design.css";
import {Orbit} from "./Orbit.js";
import {SiApple,SiNvidia,SiTesla} from "react-icons/si";

type Asset = {
  key: string; symbol: string; name: string; category: "crypto" | "equity-demo";
  assetId: string; decimals: number; totalSupply: string; icon: "dot" | "mini" | "usdt" | "ticker";
};
declare const __LOCUS_NATIVE__: { local:boolean; previousHashes:string[]; service: number; abi: NativeAbi & {codeHash:string}; issuer:string; assets: Asset[] };
const { service, abi, issuer, assets, local, previousHashes } = __LOCUS_NATIVE__;
const gateway = nativeGateway(location.origin, service, abi.codeHash, local);
const archives = previousHashes.map(hash=>({hash,api:nativeGateway(location.origin,service,hash,true)}));
type Wallet = ReturnType<typeof nativeWallet>|ExternalWallet;
const browserEnabled=abi.browserWallets==="native-v1";
const word = (s:string) => "0x" + Array.from(new TextEncoder().encode(s), x => x.toString(16).padStart(2,"0")).join("").padEnd(64,"0");

async function verifyCatalog() {
  const {rows} = await gateway.query("getAsset", assets.map(a => a.assetId));
  if (rows.length !== assets.length || !rows.every(({address, value}, i) => {
    const a = assets[i];
    const m = value as Record<string,string> | null;
    return address === a.assetId && m?.issuer === issuer && m.name === word(a.name) &&
      m.symbol === word(a.symbol) && m.decimals === String(a.decimals) && m.totalSupply === a.totalSupply;
  })) throw Error("catalog");
}

function icon(a: Asset,size=40) {
  const Mark=({AAPL:SiApple,NVDA:SiNvidia,TSLA:SiTesla} as const)[a.symbol as "AAPL"|"NVDA"|"TSLA"];
  if(a.category==="equity-demo" && Mark)return <span className={"asset-icon stock "+a.key} style={{width:size,height:size}} aria-hidden="true"><Mark size={size*.55}/></span>;
  return <AssetIcon size={size} asset={{assetIdHex:a.assetId,symbol:a.symbol,presentation:{
    class:a.category,curated:true,iconKey:a.icon,badge:a.category==="crypto"?"Test asset":"Demo equity",
  }}}/>;
}

export function Application() {
  const { language, t } = useI18n();
  const tr = (en:string, zh:string) => language === "zh-Hans" ? zh : en;
  const [wallet,setWallet] = useState<Wallet>();
  const external=wallet && "session" in wallet?wallet:undefined;
  const [restoring,setRestoring]=useState(true);
  const [writable,setWritable] = useState<boolean>();
  useEffect(()=>{
    let cancelled=false;
    let timer:number;
    async function pollHealth(){
      try {
        const response=await fetch("/v1/health",{cache:"no-store",signal:AbortSignal.timeout(10000)});
        const status=await response.json();
        if(!cancelled) setWritable(response.ok && status.service===service && status.codeHash===abi.codeHash && status.writable===true && (status.confirmation==="local")===local);
      } catch { if(!cancelled) setWritable(false); }
      if(!cancelled) timer=window.setTimeout(pollHealth,15000);
    }
    void pollHealth();
    return ()=>{cancelled=true;window.clearTimeout(timer);};
  },[]);
  const [selected,select] = useState(assets[0]);
  const [balances,setBalances] = useState<Record<string,string>>({});
  const [slot,setSlot] = useState(0);
  const [to,setTo] = useState("");
  const [amount,setAmount] = useState("");
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [event,setEvent] = useState<NativeStatus>();
  const [copied,setCopied] = useState(false);
  const balance = (a:Asset) => BigInt(balances[a.key] ?? "0");
  let units = 0n;
  try { units = parseUnits(amount, selected.decimals); } catch { /* Incomplete amount. */ }
  const valid = (/^0x(05|00)[0-9a-f]{62}$/.test(to) || (browserEnabled && /^0x(03|04)[0-9a-f]{62}$/.test(to))) && !/^0x..0{62}$/.test(to) && to !== wallet?.address;
  const canSend = writable===true && !!wallet && slot > 0 && valid && units > 0n && units <= balance(selected);
  const unavailable = tr("Unable to verify this deployment. Refresh to retry.", "无法核验部署，请刷新重试。");

  async function refresh(current:Wallet) {
    await verifyCatalog();
    const snap = await gateway.query("getPortfolio", [current.address]);
    setBalances((snap.rows[0].value ?? {}) as Record<string,string>);
    setSlot(snap.finalized===false ? snap.height : snap.finalized.slot);
    await readPool(current);
    return snap.rows[0];
  }
  async function load(current:Wallet) {
    setBusy(true); setError("");
    try { await refresh(current); }
    catch { setSlot(0); setError(unavailable); }
    finally { setBusy(false); }
  }
  const hasPool=abi.actions.some(a=>a.name==="swap");
  const routes: AppRoute[] = hasPool?["assets","send","swap","liquidity","faucet","activity"]:["assets","send","faucet","activity"];
  const bases=assets.filter(a=>abi.actions.some(op=>op.name==="swap"+suffix(a)));
  const [pools,setPools]=useState<Record<string,Pool>>({});
  const pool=pools.dot;
  const readId=useRef(0);
  const [searchParams,setSearchParams]=useState(()=>location.pathname==="/liquidity/new"?"?pool=dot":location.search);
  const [dialog,show]=useState("");
  const [unlocking,setUnlocking]=useState(false);
  const [filter,filterBy]=useState("all");
  const [search,find]=useState("");
  const [review,setReview]=useState<{name:string;args:Record<string,bigint|string>;summary:string}>();
  const scope=service+"."+abi.codeHash;
  const connect=()=>{if(!restoring)show("connect");};
  async function readPool(account?:Wallet){
    if(!hasPool)return;
    const id=++readId.current;
    for(let attempt=0;attempt<3;attempt++){
      const [result,...positions]=await Promise.all([
        gateway.query("getPool",bases.map(a=>a.key==="dot"?issuer:a.assetId)),
        ...(account?bases.map(a=>gateway.query("getPosition"+suffix(a),[account.address])):[])
      ]);
      if(id!==readId.current)return;
      if(result.finalized===false && positions.some(p=>p.finalized!==false || p.height!==result.height))continue;
      const snapshot:Record<string,Pool>={};
      for(const [i,a] of bases.entries()){
        const v=result.rows[i].value as Record<string,string>;
        const lp=positions[i]?.rows[0].value as {shares:string}|null;
        if(!v || BigInt(v.supply)<=0n || BigInt(v.x)<=0n || BigInt(v.y)<=0n)throw Error("pool");
        snapshot[a.key]={x:BigInt(v.x),y:BigInt(v.y),supply:BigInt(v.supply),shares:BigInt(lp?.shares??0)};
      }
      setPools(snapshot);
      return;
    }
    throw Error("inconsistent pool snapshot");
  }
  const reload=()=>wallet?load(wallet):readPool().then(()=>setError("")).catch(()=>setError(unavailable));
  useEffect(()=>{
    let alive=true;
    const record=localRecord();
    const saved=browserEnabled && sessionStorage.getItem(externalKey);
    const restored=saved?restoreExternal(scope):resume(scope,record);
    void restored.then(current=>{
      if(!alive){current?.lock();return;}
      if(current) open(current);
      else void readPool().catch(()=>setError(unavailable));
    }).catch(()=>{
      if(!alive)return;
      if(saved)sessionStorage.removeItem(externalKey);
      else disconnect();
      void readPool().catch(()=>setError(unavailable));
    }).finally(()=>{if(alive)setRestoring(false);});
    return ()=>{alive=false;};
  },[]);
  const asset=(key:string)=>assets.find(a=>a.key===key)!;
  function request(name:string,args:Record<string,bigint|string>,summary:string){
    setReview({name,args,summary});show("review");
  }
  const current = () => {
    if(location.pathname==="/faucet") return "faucet" as const;
    const route = routeFromPath(location.pathname,"/");
    if(hasPool && route==="liquidity-new")return "liquidity";
    return routes.includes(route) ? route : "assets";
  };
  const [page,setPage] = useState(current);
  const [ids,setIds] = useState<string[]>([]);
  const historyKey = (address:string,hash=abi.codeHash) => ["jam",service,hash,address].join(".");
  const readIds=(key:string)=>(localStorage.getItem(key)??"").split(",").filter(id=>/^[a-f0-9]{64}$/.test(id)).slice(0,30);
  const archived = new Map(wallet?archives.flatMap(({hash,api})=>
    readIds(historyKey(wallet.address,hash)).map(id=>[id,api] as const)):[]);
  const status=(id:string)=>(archived.get(id)??gateway).status(id);
  function navigate(route: AppRoute,query="") {
    if (!routes.includes(route)) return;
    history.pushState(null,"",pathForRoute(route,"/")+query);
    setSearchParams(location.search);
    show("");setPage(route);setEvent(undefined);setError("");
  }
  function open(current:Wallet) {
    show("");setWallet(current);
    setIds(readIds(historyKey(current.address)));
    void load(current);
  }
  function lock(){
    sessionStorage.removeItem(externalKey);disconnect();wallet?.lock();
    location.reload();
  }
  useEffect(()=>{
    if(!external)return;
    return watchBrowserSession(external.session,address=>{
      const expected=external.session.address;
      if(external.kind==="evm"?address?.toLowerCase()!==expected.toLowerCase():address!==expected)lock();
    });
  },[external]);
  function backup(){
    const data=localRecord();
    if(!wallet || !data || JSON.parse(data).address!==wallet.address) return;
    const link=document.createElement("a");
    link.href=URL.createObjectURL(new Blob([data],{type:"application/json"}));
    link.download="locus-jam-"+wallet.address.slice(0,12)+".json";
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  }
  useEffect(()=>{
    const pop=()=>{setPage(current());setSearchParams(location.pathname==="/liquidity/new"?"?pool=dot":location.search);show("");setEvent(undefined);};
    const changed=(e:StorageEvent)=>{if(!e.key || e.key===vaultKey || e.key===legacyKey){disconnect();location.reload();}};
    window.addEventListener("popstate",pop);
    window.addEventListener("storage",changed);
    return ()=>{window.removeEventListener("popstate",pop);window.removeEventListener("storage",changed);};
  },[]);
  useEffect(() => () => wallet?.lock(), [wallet]);

  async function send() {
    if (!wallet || !review || !writable || busy) return;
    const {name,args}=review;
    setBusy(true); setError(""); setEvent(undefined);
    let signed=false;
    try {
      const row = await refresh(wallet);
      const latest = row.value as Record<string,string> | null;
      if (name==="transfer" && BigInt(latest?.[selected.key] ?? 0) < units) throw Error("balance");

      const packet = await wallet.sign(abi,service,BigInt(row.nonce),name,args);
      signed=true;
      const id=nativeTransactionId(packet);
      const recent=[id,...ids.filter(previous=>previous!==id)].slice(0,30);
      setIds(recent);
      localStorage.setItem(historyKey(wallet.address),recent.join(","));
      setEvent({id,state:"unknown"});
      const tx = await gateway.submit(name,args,packet);
      setEvent(tx);
      await new Promise<void>((resolve,reject) => {
        gateway.subscribe(tx.id, status => {
          setEvent(status);
          if (status.state === "finalized" || status.state === "committed") resolve();
          if (status.state === "unknown" || status.state === "rejected" || status.state === "failed") reject(Error(status.state));
        },reject);
      });
      await refresh(wallet);
      setAmount("");
    } catch {
      setError(!signed && external?tr("Signing was not completed. No transaction submitted.","未完成签名，交易未提交。"):tr("Check the receipt and balances before retrying.", "请先核对回执和余额，再决定是否重试。"));
    } finally { setBusy(false);show("");setReview(undefined); }
  }

  const title=page==="faucet"?tr("Faucet","水龙头"):t(page==="send"?"common.send":page==="activity"?"common.activity":page==="swap"?"common.swap":page==="liquidity"?"common.liquidity":"common.assets");
  const account = wallet?<button className="profile-pill profile-button identity-trigger" onClick={()=>show("account")}>
    {external?<IdentityIcon kind={external.kind} size={18}/>:<ShieldCheck size={18}/>}{wallet.address.slice(0,8)}…{wallet.address.slice(-5)}</button>:
    <ActionButton variant="primary" className="wallet-connect-button" loading={restoring} icon={WalletIcon} onClick={connect}>{t("common.connect")}</ActionButton>;
  const filters=[["all",t("common.all")],["crypto",t("common.crypto")],["equity-demo",t("common.equities")],["custom",t("common.custom")]];
  const visible=assets.filter(a=>(filter==="all" || a.category===filter) && (a.name+" "+a.symbol+" "+a.assetId).toLowerCase().includes(search.trim().toLowerCase()));
  const details=(a:Asset)=>{select(a);setAmount("");show("details");};
  const display=(a:Asset)=>wallet && slot?formatUnits(balance(a),a.decimals):"—";
  const done=event?.state==="committed" || event?.state==="finalized";
  return <div className="app-shell" data-locus-mode={local?"devnode":"jamixir"}>
    <Sidebar page={page} visibleRoutes={routes} navigateToPage={navigate}/>
    <MobileNavigation route={page} visibleRoutes={routes} homeHref="/" onHome={()=>navigate("assets")} onNavigate={navigate}>{account}</MobileNavigation>
    <main className="main">
    <header className="topbar"><h1>{title}</h1><small className="network-label" data-ready={String(writable)}>{local?"JamScript DevNode":"Jamixir · DevNet"}</small>{account}</header>
    <h1 className="compact-heading">{title}</h1>
    {writable===false && <p role="status">{tr("Network unavailable. Transactions are paused.","网络暂不可用，交易已暂停。")}</p>}
    {error && <p className="inline-alert" role="alert">{error}</p>}
    {page==="assets" && <section className="page directory">
      <div className="card ledger">
      <div className="assets-toolbar assets-toolbar--network"><div className="assets-toolbar-controls">
        <ResponsiveSelect id="asset-filter" ariaLabel={t("assets.filter")} value={filter} onValueChange={filterBy}
          options={filters.map(([value,label])=>({value,label,textValue:label}))}/>
        <label className="assets-search"><Search size={17}/><input className="search" aria-label={t("assets.search")} value={search}
          placeholder={t("assets.searchPlaceholder")} onChange={e=>find(e.target.value)}/></label>
      </div><button className="sync" aria-label={tr("Refresh","刷新")} title={tr("Refresh","刷新")} disabled={busy} onClick={reload}><RefreshCw size={16}/></button></div>
      <div className="ledger-caption"><span>{tr("Asset","资产")} · {visible.length}</span><span>{tr("Balance","余额")}</span></div>
      <div className="asset-list">
        {!visible.length && <div className="empty-state">{t("assets.noMatches")}</div>}
        {visible.map(a=><div className="asset-row" data-asset={a.key} key={a.key}>
          <button className="asset-row-open" onClick={()=>details(a)}>{icon(a)}
            <span className="asset-row-info"><strong>{a.symbol}</strong><small>{a.name}</small></span></button>
          <span className="asset-row-balance"><strong>{display(a)}</strong></span><ChevronRight size={16} aria-hidden="true"/></div>)}
      </div></div>
      <aside className="rail">
        <div className="drop-banner">
          <Orbit/>
          <span><Droplet size={17}/>{tr("DevNet faucet","开发网水龙头")}</span>
          <strong>100 DOT</strong>
          <small>{tr("Per wallet every 24 hours","每个钱包每 24 小时可领取一次")}</small>
          <button onClick={()=>navigate("faucet")}>{tr("Get DOT","领取 DOT")}<ArrowRight size={16}/></button>
        </div>
        {hasPool && <div className="card pool-preview">
          <div className="pair-name"><span>{icon(asset("dot"),34)}{icon(asset("usdt"),34)}</span>DOT / USDT</div>
          <p>{tr("Pool reserves","池内储备")}</p>
          <div>DOT<strong>{pool?formatUnits(pool.x,4):"—"}</strong></div>
          <div>USDT<strong>{pool?formatUnits(pool.y,4):"—"}</strong></div>
          <footer><ActionButton onClick={()=>navigate("swap")}>{t("common.swap")}</ActionButton>
          <ActionButton onClick={()=>navigate("liquidity")}>{tr("All pools","全部池")}</ActionButton></footer>
        </div>}
      </aside>
    </section>}
    {page==="faucet" && !restoring && <div className="native-locus"><Faucet browserEnabled={browserEnabled} writable={writable===true} gateway={gateway} account={wallet?.address}
      scope={scope} onPaid={()=>{if(wallet)void load(wallet);}}/></div>}
    {(page==="swap" || page==="liquidity") && <Pools key={page} swap={page==="swap"} search={searchParams} bases={bases} pools={pools} navigate={navigate} icon={key=>icon(asset(key),28)}
      connected={!!wallet} busy={busy} writable={!!writable} balance={key=>balance(asset(key))}
      refresh={reload} connect={connect} review={request}/>}
    {page==="send" && <section className="page page--narrow send-page"><div className="card swap-card market">
      <AssetAmountInput id="native-amount" ariaLabel={t("common.amount")} amount={amount} onAmountChange={setAmount}
        label={t("common.amount")} selector={<button className="market-token native-pick" onClick={()=>show("pick")}>{icon(selected,28)}{selected.symbol} ⌄</button>}
        balance={display(selected)} disabled={busy} onMax={wallet?()=>setAmount(display(selected)):undefined}/>
      <label>{t("common.recipient")}<input className="native-to" disabled={busy} value={to} placeholder="0x…" onChange={e=>setTo(e.target.value.trim().toLowerCase())}/></label>
      {to && !valid && <small role="alert">{tr("Enter another DevNode wallet address.","请输入其他 DevNode 钱包地址。")}</small>}
      <ActionButton variant="primary" fullWidth icon={ArrowUpRight} disabled={!!wallet && (!canSend || busy)}
        onClick={wallet?()=>request("transfer",{assetId:selected.assetId,to,amount:units},amount+" "+selected.symbol+" → "+to):connect}>
        {wallet?t("common.send"):t("common.connect")}</ActionButton>
    </div></section>}
    {page==="activity" && <section className="page card swap-card jam-history">
      {!wallet?<ActionButton onClick={connect}>{t("common.connect")}</ActionButton>:!ids.length && !archived.size?<p>{tr("No transactions on this device.","此设备暂无交易。")}</p>:
        [...ids,...archived.keys()].map(id=><button key={id} className="native-row" onClick={async()=>{
          setError("");setEvent(undefined);
          try {setEvent(await status(id));} catch {setError(unavailable);}
        }}><code>{id}</code>{archived.has(id) && <small>{tr("Previous deployment","上个版本")}</small>}</button>)}
    </section>}
    {event && <div className="page page--narrow native-receipt" data-status={event.state} role="status">
        <strong>{done?(event.wroteState?tr("Transaction confirmed","交易已确认"):tr("No changes. Refresh the quote.","交易未生效，请刷新报价。")):event.state}</strong>
        <code>{event.id}</code>
        <ActionButton size="small" disabled={busy} onClick={()=>status(event.id).then(setEvent).catch(()=>setError(unavailable))}>{t("common.retryStatus")}</ActionButton>
    </div>}
    </main>
    <Modal open={dialog==="connect"} title={t("common.connect")} onClose={()=>{if(!unlocking)show("");}}>
      <WalletPicker enabled={browserEnabled} scope={scope} open={open} pending={setUnlocking}/>
    </Modal>
    <Modal open={dialog==="account"} title={t("accounts.center")} onClose={()=>show("")} footer={<div className="market">
      {!external && <ActionButton icon={Download} fullWidth onClick={backup}>{tr("Back up wallet","备份钱包")}</ActionButton>}
      <ActionButton icon={Unplug} fullWidth variant="danger" disabled={busy} onClick={lock}>{tr("Disconnect","断开连接")}</ActionButton>
    </div>}>
      {wallet && <div className="market">{external?<><strong>{names[external.kind]}</strong><code>{external.session.address}</code></>:
          <strong>ML-DSA-65</strong>}
        <small>{tr("DevNode address","DevNode 地址")}</small>
        <code data-address={wallet.address}>{wallet.address}</code>
        <ActionButton icon={Copy} onClick={async()=>{await navigator.clipboard.writeText(wallet.address);setCopied(true);}}>
          {copied?t("common.copied"):t("common.copy")}</ActionButton></div>}
    </Modal>
    <Modal open={dialog==="details"} title={selected.name} onClose={()=>show("")}>
      <div className="market"><strong className="market-token">{icon(selected)}{display(selected)} {selected.symbol}</strong>
      <small>{tr("Total supply","总发行量")} · {formatUnits(BigInt(selected.totalSupply),selected.decimals)}</small>
      <code>{selected.assetId}</code>
      <ActionButton variant="primary" onClick={()=>navigate("send")}>{t("common.send")}</ActionButton></div>
    </Modal>
    <Modal open={dialog==="pick"} title={t("common.assets")} onClose={()=>show("")}>
      {assets.map(a=><button key={a.key} className="native-row" onClick={()=>{select(a);setAmount("");show("");}}>{icon(a)}<strong>{a.symbol}</strong><span>{display(a)}</span></button>)}
    </Modal>
    <Modal open={dialog==="review"} title={tr("Review transaction","确认交易")} onClose={()=>{if(!busy)show("");}}>
      <div className="market"><strong>{review?.summary}</strong>
        <ActionButton loading={busy} variant="primary" fullWidth disabled={!writable} onClick={send}>{tr("Confirm","确认")}</ActionButton>
      </div>
    </Modal>
  </div>;
}

import { useEffect, useState } from "react";
import { Sidebar } from "../src/components/Sidebar.js";
import { MobileNavigation } from "../src/components/MobileNavigation.js";
import { routeFromPath, pathForRoute, type AppRoute } from "../src/navigation/routes.js";
import { Vault, vaultKey } from "./Vault.js";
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
import "./native.css";

type Asset = {
  key: string; symbol: string; name: string; category: "crypto" | "equity-demo";
  assetId: string; decimals: number; totalSupply: string; icon: "dot" | "mini" | "usdt" | "ticker";
};
declare const __LOCUS_NATIVE__: { local:boolean; service: number; abi: NativeAbi & {codeHash:string}; issuer:string; assets: Asset[] };
const { service, abi, issuer, assets, local } = __LOCUS_NATIVE__;
const gateway = nativeGateway(location.origin, service, abi.codeHash, local);
type Wallet = ReturnType<typeof nativeWallet>;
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

function icon(a: Asset) {
  return <AssetIcon asset={{assetIdHex:a.assetId,symbol:a.symbol,presentation:{
    class:a.category,curated:true,iconKey:a.icon,badge:a.category==="crypto"?"Test asset":"Demo equity",
  }}}/>;
}

export function Application() {
  const { language, t } = useI18n();
  const tr = (en:string, zh:string) => language === "zh-Hans" ? zh : en;
  const [wallet,setWallet] = useState<Wallet>();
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
  const valid = /^0x(05|00)[0-9a-f]{62}$/.test(to) && to !== wallet?.address;
  const canSend = writable===true && !!wallet && slot > 0 && valid && units > 0n && units <= balance(selected);
  const unavailable = tr("Unable to verify this deployment. Refresh to retry.", "无法核验部署，请刷新重试。");

  async function refresh(current:Wallet) {
    await verifyCatalog();
    const snap = await gateway.query("getPortfolio", [current.address]);
    setBalances((snap.rows[0].value ?? {}) as Record<string,string>);
    setSlot(snap.finalized===false ? snap.height : snap.finalized.slot);
    return snap.rows[0];
  }
  async function load(current:Wallet) {
    setBusy(true); setError("");
    try { await refresh(current); }
    catch { setSlot(0); setError(unavailable); }
    finally { setBusy(false); }
  }
  const routes: AppRoute[] = ["assets","send","faucet","activity"];
  const current = () => {
    if(location.pathname==="/faucet") return "faucet" as const;
    const route = routeFromPath(location.pathname,"/");
    return routes.includes(route) ? route : "assets";
  };
  const [page,setPage] = useState(current);
  const [ids,setIds] = useState<string[]>([]);
  const historyKey = (address:string) => ["jam",service,abi.codeHash,address].join(".");
  function navigate(route: AppRoute) {
    if (!routes.includes(route)) return;
    history.pushState(null,"",pathForRoute(route,"/"));
    setPage(route);
  }
  function open(current:Wallet) {
    setWallet(current);
    setIds((localStorage.getItem(historyKey(current.address)) ?? "").split(",").filter(id=>/^[a-f0-9]{64}$/.test(id)));
    void load(current);
  }
  function lock(){
    wallet?.lock();
    location.reload();
  }
  function backup(){
    const data=localStorage.getItem(vaultKey);
    if(!wallet || !data || JSON.parse(data).address!==wallet.address) return;
    const link=document.createElement("a");
    link.href=URL.createObjectURL(new Blob([data],{type:"application/json"}));
    link.download="locus-jam-"+wallet.address.slice(0,12)+".json";
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  }
  useEffect(()=>{
    const pop=()=>setPage(current());
    const changed=(e:StorageEvent)=>{if(!e.key || e.key===vaultKey) location.reload();};
    window.addEventListener("popstate",pop);
    window.addEventListener("storage",changed);
    return ()=>{window.removeEventListener("popstate",pop);window.removeEventListener("storage",changed);};
  },[]);
  useEffect(() => () => wallet?.lock(), [wallet]);

  async function send() {
    if (!wallet || !canSend || busy) return;
    setBusy(true); setError(""); setEvent(undefined);
    try {
      const row = await refresh(wallet);
      const latest = row.value as Record<string,string> | null;
      if (BigInt(latest?.[selected.key] ?? 0) < units) throw Error("balance");
      const args = {assetId:selected.assetId, to, amount:units};
      const packet = wallet.sign(abi,service,BigInt(row.nonce),"transfer",args);
      const id=nativeTransactionId(packet);
      const recent=[id,...ids.filter(previous=>previous!==id)].slice(0,30);
      setIds(recent);
      localStorage.setItem(historyKey(wallet.address),recent.join(","));
      setEvent({id,state:"unknown"});
      const tx = await gateway.submit("transfer",args,packet);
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
      setError(tr("Check the receipt and balances before retrying.", "请先核对回执和余额，再决定是否重试。"));
    } finally { setBusy(false); }
  }

  const lockButton = wallet && <ActionButton size="small" onClick={lock}>{tr("Lock","锁定")}</ActionButton>;
  return <div className="app-shell" data-locus-mode="jamixir">
    <Sidebar page={page} visibleRoutes={routes} navigateToPage={navigate}/>
    <MobileNavigation route={page} visibleRoutes={routes} homeHref="/" onHome={()=>navigate("assets")} onNavigate={navigate}>{lockButton}</MobileNavigation>
    <main className="main">
    <header className="topbar">{lockButton}</header>
    <div className="native-locus">
    <header><strong>{page==="faucet"?tr("Faucet","水龙头"):t(page==="send"?"common.send":page==="activity"?"common.activity":"common.assets")}</strong><span>{local?"JamScript DevNode":"Jamixir · DevNet"} #{service}</span></header>
    {writable===false && <p role="status">{local ? tr("DevNode unavailable. Transfers and claims are paused.","开发节点暂不可用，转账和领取已暂停。") : tr("Read-only while validators synchronize. Transfers and claims are paused.","节点同步中，当前仅可查询，转账和领取已暂停。")}</p>}
    {page==="faucet"? <Faucet writable={writable===true} gateway={gateway} account={wallet?.address} scope={service+"."+abi.codeHash} onPaid={()=>{if(wallet)void load(wallet);}}/> : !wallet ? <Vault open={open}/> : <>
      <section className="native-id">
        <strong>{wallet.address.startsWith("0x05")?"ML-DSA-65":"Ed25519"}</strong>
        <code data-address={wallet.address}>{wallet.address}</code>
        <ActionButton size="small" onClick={backup}>{tr("Back up wallet","备份钱包")}</ActionButton>
        <ActionButton size="small" icon={Copy} onClick={async()=>{await navigator.clipboard.writeText(wallet.address);setCopied(true);}}>
          {copied?t("common.copied"):t("common.copy")}
        </ActionButton>
      </section>
      {error && <p role="alert">{error}</p>}
      {page==="activity" ? <section className="jam-history">
        {!ids.length && <p>{tr("No transfers on this device.","此设备暂无转账。")}</p>}
        {ids.map(id=><button key={id} className="native-row" onClick={async()=>{
          setError("");setEvent(undefined);
          try {setEvent(await gateway.status(id));} catch {setError(unavailable);}
        }}><code>{id}</code></button>)}
      </section> : <div className={"native-grid jam-"+page}>
        <section><header><h2>{t("common.assets")}</h2>
          <ActionButton icon={RefreshCw} disabled={busy} size="small" onClick={()=>load(wallet)}>{tr("Refresh","刷新")}</ActionButton>
        </header>
        {["crypto","equity-demo"].map(group=><div key={group}>
          <h3>{group==="crypto"?t("common.crypto"):t("common.equities")}</h3>
          {assets.filter(a=>a.category===group).map(a=>
            <button key={a.key} data-asset={a.key} disabled={busy} className="native-row" aria-pressed={selected===a}
              onClick={()=>{select(a);setAmount("");if(page==="assets")navigate("send");}}>
              {icon(a)}<strong>{a.symbol}</strong><span>{slot?formatUnits(balance(a),a.decimals):"—"}</span>
            </button>)}
        </div>)}
        </section>
        <section><h2>{t("common.send")}</h2>
          <label>{t("common.recipient")}<input className="native-to" disabled={busy} value={to} placeholder="0x…" onChange={e=>setTo(e.target.value.trim().toLowerCase())}/></label>
          <AssetAmountInput id="native-amount" ariaLabel="Amount" amount={amount} onAmountChange={setAmount}
            label={t("common.amount")} selector={<strong>{selected.symbol}</strong>} disabled={busy}
            onMax={()=>setAmount(formatUnits(balance(selected),selected.decimals))}/>
          <ActionButton variant="primary" fullWidth icon={ArrowUpRight} loading={busy} disabled={!canSend} onClick={send}>{t("common.send")}</ActionButton>
          <p>{slot ? (local ? tr("Local #","本地高度 #") : "Finalized #")+slot : "—"} · {tr("Demo assets only","仅限演示资产")}</p>
        </section>
      </div>}
          {event && <div className="native-receipt" data-status={event.state} role="status">
            <strong>{event.state==="finalized" || event.state==="committed" ? (event.wroteState ? tr("Transfer confirmed","转账已确认") : tr("No transfer","未发生转账")) : event.state}</strong>
            <code>{event.id}</code>
            <ActionButton size="small" disabled={busy} onClick={()=>gateway.status(event.id).then(setEvent).catch(()=>setError(unavailable))}>{t("common.retryStatus")}</ActionButton>
          </div>}
    </>}
    </div></main>
  </div>;
}

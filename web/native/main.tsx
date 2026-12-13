import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { nativeGateway, nativeWallet, type NativeAbi, type NativeStatus } from "@jamscript/client/native";
import { formatUnits, parseUnits } from "../../sdk/src/amount.js";
import { I18nProvider, useI18n } from "../src/i18n/I18nProvider.js";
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
declare const __LOCUS_NATIVE__: { service: number; abi: NativeAbi & {codeHash:string}; issuer:string; assets: Asset[] };
const { service, abi, issuer, assets } = __LOCUS_NATIVE__;
const gateway = nativeGateway("http://127.0.0.1:8787", service, abi.codeHash);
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

function App() {
  const { language, t } = useI18n();
  const tr = (en:string, zh:string) => language === "zh-Hans" ? zh : en;
  const [wallet,setWallet] = useState<Wallet>();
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
  const canSend = !!wallet && slot > 0 && valid && units > 0n && units <= balance(selected);
  const unavailable = tr("Unable to verify this deployment. Refresh to retry.", "无法核验部署，请刷新重试。");

  async function refresh(current:Wallet) {
    await verifyCatalog();
    const snap = await gateway.query("getPortfolio", [current.address]);
    setBalances((snap.rows[0].value ?? {}) as Record<string,string>);
    setSlot(snap.finalized.slot);
    return snap.rows[0];
  }
  async function load(current:Wallet) {
    setBusy(true); setError("");
    try { await refresh(current); }
    catch { setSlot(0); setError(unavailable); }
    finally { setBusy(false); }
  }
  function create(kind:"ml-dsa-65"|"ed25519") {
    const seed = crypto.getRandomValues(new Uint8Array(32));
    const current = nativeWallet(seed,kind,"dual-v1");
    seed.fill(0);
    setWallet(current);
    void load(current);
  }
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
      const tx = await gateway.submit("transfer",args,packet);
      setEvent(tx);
      await new Promise<void>((resolve,reject) => {
        gateway.subscribe(tx.id, status => {
          setEvent(status);
          if (status.state === "finalized") resolve();
          if (status.state === "unknown" || status.state === "rejected") reject(Error(status.state));
        },reject);
      });
      await refresh(wallet);
      setAmount("");
    } catch {
      setError(tr("Check the receipt and balances before retrying.", "请先核对回执和余额，再决定是否重试。"));
    } finally { setBusy(false); }
  }

  return <main className="native-locus">
    <header><strong>Locus</strong><span>JAM · DevNet #{service}</span></header>
    {!wallet ? <section className="native-connect">
      <ShieldCheck size={44}/><h1>{tr("Create a temporary wallet","创建临时钱包")}</h1>
      <p>{tr("Demo assets only. Reloading removes this key.","仅用于演示资产，刷新页面会清除密钥。")}</p>
      <ActionButton variant="primary" fullWidth onClick={()=>create("ml-dsa-65")}>ML-DSA-65</ActionButton>
      <ActionButton fullWidth onClick={()=>create("ed25519")}>Ed25519</ActionButton>
    </section> : <>
      <section className="native-id">
        <strong>{wallet.address.startsWith("0x05")?"ML-DSA-65":"Ed25519"}</strong>
        <code data-address={wallet.address}>{wallet.address}</code>
        <ActionButton size="small" icon={Copy} onClick={async()=>{await navigator.clipboard.writeText(wallet.address);setCopied(true);}}>
          {copied?t("common.copied"):t("common.copy")}
        </ActionButton>
      </section>
      {error && <p role="alert">{error}</p>}
      <div className="native-grid">
        <section><header><h2>{t("common.assets")}</h2>
          <ActionButton icon={RefreshCw} disabled={busy} size="small" onClick={()=>load(wallet)}>{tr("Refresh","刷新")}</ActionButton>
        </header>
        {["crypto","equity-demo"].map(group=><div key={group}>
          <h3>{group==="crypto"?t("common.crypto"):t("common.equities")}</h3>
          {assets.filter(a=>a.category===group).map(a=>
            <button key={a.key} data-asset={a.key} disabled={busy} className="native-row" aria-pressed={selected===a}
              onClick={()=>{select(a);setAmount("");}}>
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
          {event && <div className="native-receipt" data-status={event.state} role="status">
            <strong>{event.state==="finalized" ? (event.wroteState ? tr("Transfer confirmed","转账已确认") : tr("No transfer","未发生转账")) : event.state}</strong>
            <code>{event.id}</code>
            <ActionButton size="small" disabled={busy} onClick={()=>gateway.status(event.id).then(setEvent).catch(()=>setError(unavailable))}>{t("common.retryStatus")}</ActionButton>
          </div>}
          <p>{slot ? "Finalized #"+slot : "—"} · {tr("Demo assets only","仅限演示资产")}</p>
        </section>
      </div>
    </>}
  </main>;
}
createRoot(document.getElementById("root")!).render(<I18nProvider><App/></I18nProvider>);

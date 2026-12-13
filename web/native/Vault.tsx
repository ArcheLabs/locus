import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { nativeWallet } from "@jamscript/client/native";
import { ActionButton } from "../src/components/ActionButton.js";
import { useI18n } from "../src/i18n/I18nProvider.js";
import { encryptPqcSeed, withDecryptedPqcSeed } from "../src/session/pqcKeyBackup.js";

type Kind = "ml-dsa-65" | "ed25519";
export type Wallet = ReturnType<typeof nativeWallet>;
export const vaultKey = "locus.jam.wallet.v1";

export function Vault({open}: {open: (wallet:Wallet)=>void}) {
  const {language} = useI18n();
  const tr = (en:string,zh:string)=>language==="zh-Hans"?zh:en;
  const [stored] = useState(()=>localStorage.getItem(vaultKey));
  const [file,setFile] = useState<File>();
  const [kind,setKind] = useState<Kind>("ml-dsa-65");
  const [password,setPassword] = useState("");
  const [confirmation,confirm] = useState("");
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const creating = !stored && !file;
  async function submit(){
    if (busy || !password || (creating && (password.length<12 || confirmation!==password))) return;
    setBusy(true);
    setError("");
    let wallet: Wallet | undefined;
    try {
      if (file && file.size>1024) throw Error();
      let raw = stored ?? await file?.text();
      if(raw) {
        const record = JSON.parse(raw);
        const alg = record.kind;
        if (alg!=="ml-dsa-65" && alg!=="ed25519") throw Error();
        wallet = await withDecryptedPqcSeed(Uint8Array.from(atob(record.data),s=>s.charCodeAt(0)),password,
          seed=>nativeWallet(seed,alg,"dual-v1"),alg);
        if(wallet.address!==record.address) throw Error();
        raw=JSON.stringify({kind:alg,address:wallet.address,data:record.data});
      } else {
        if (!creating) throw Error();
        const seed = crypto.getRandomValues(new Uint8Array(32));
        try {
          const data = btoa(String.fromCharCode(...await encryptPqcSeed(seed,password,kind)));
          wallet = nativeWallet(seed,kind,"dual-v1");
          raw = JSON.stringify({kind,address:wallet.address,data});
        } finally {seed.fill(0);}
      }
      if (localStorage.getItem(vaultKey)!==stored) throw Error();
      if(!stored) localStorage.setItem(vaultKey,raw);
      open(wallet);
    } catch {
      wallet?.lock();
      setError(tr("Check your password, backup and browser storage.","请检查密码、备份文件及浏览器存储权限。"));
    } finally {setBusy(false);}
  }
  return <form onSubmit={e=>{e.preventDefault();void submit();}}>
    <section className="native-connect">
      <ShieldCheck size={36}/>
      <h1>{stored?tr("Unlock wallet","解锁钱包"):file?tr("Import wallet","导入钱包"):tr("Create wallet","创建钱包")}</h1>
      {creating && <div className="jam-kinds">{(["ml-dsa-65","ed25519"] as const).map(k=>
        <button key={k} type="button" disabled={busy} aria-pressed={kind===k} onClick={()=>setKind(k)}>{k==="ed25519"?"Ed25519":"ML-DSA-65"}</button>)}</div>}
      <input className="native-to" type="password" disabled={busy} aria-label={tr("Password","密码")} placeholder={creating?tr("Password · 12+ characters","密码 · 至少 12 位"):tr("Password","密码")} autoComplete={creating?"new-password":"current-password"} value={password} onChange={e=>setPassword(e.target.value)}/>
      {creating && <input type="password" className="native-to" aria-label={tr("Confirm password","确认密码")} placeholder={tr("Confirm password","确认密码")} autoComplete="new-password" disabled={busy} value={confirmation} onChange={e=>confirm(e.target.value)}/>}
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="jam-open" disabled={busy || !password || (creating && (password.length<12 || password!==confirmation))}>{busy?"…":stored?tr("Unlock","解锁"):creating?tr("Create wallet","创建钱包"):tr("Import","导入")}</button>
      {!stored && <label>{file?.name ?? tr("Import wallet","导入钱包")}<input hidden type="file" accept=".json" disabled={busy} onChange={e=>setFile(e.target.files?.[0])}/></label>}
      {file && <ActionButton disabled={busy} onClick={()=>setFile(undefined)}>{tr("Cancel","取消")}</ActionButton>}
      <p>{tr("DevNet only. Keep an encrypted backup and your password.","仅限开发网。请妥善保存加密备份和密码。")}</p>
    </section>
  </form>;
}

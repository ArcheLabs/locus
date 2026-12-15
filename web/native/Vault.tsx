import {StatusPanel} from "./StatusPanel.js";
import { useState } from "react";
import { remember, localKind as kind, localRecord, vaultKey } from "./session.js";
import { SegmentedControl } from "../src/components/SegmentedControl.js";
import { FieldMessage } from "../src/forms/FieldMessage.js";
import { ShieldCheck } from "lucide-react";
import { nativeWallet } from "@jamscript/client/native";

import { useI18n } from "../src/i18n/I18nProvider.js";
import { encryptPqcSeed, withDecryptedPqcSeed } from "../src/session/pqcKeyBackup.js";

const minLength = 8;
export type Wallet = ReturnType<typeof nativeWallet>;

export function Vault({open,scope,pending}: {pending:(value:boolean)=>void;scope:string;open: (wallet:Wallet)=>void}) {
  const {language} = useI18n();
  const tr = (en:string,zh:string)=>language==="zh-Hans"?zh:en;
  const [stored] = useState(localRecord);
  const [file,setFile] = useState<File>();
  const [password,setPassword] = useState("");
  const [confirmation,confirm] = useState("");
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [mode,setMode]=useState("create");
  const creating = !stored && mode==="create";
  const tooShort = creating && [...password].length < minLength;
  const mismatch = creating && confirmation.length > 0 && password !== confirmation;
  const canSubmit = !busy && !!password && (creating
    ? !tooShort && password === confirmation
    : !!stored || !!file);
  const requirement = tr(`At least ${minLength} characters`, `至少 ${minLength} 位`);
  async function submit(){
    if (!canSubmit) return;
    setBusy(true);pending(true);
    setError("");
    let wallet: Wallet | undefined;
    try {
      if (file && file.size>1024) throw Error();
      let raw = stored ?? await file?.text();
      if(raw) {
        const record = JSON.parse(raw);
        if(record.kind!==kind){
          setError(tr("Select an ML-DSA-65 wallet backup.","请选择 ML-DSA-65 钱包备份。"));
          return;
        }
        wallet = await withDecryptedPqcSeed(Uint8Array.from(atob(record.data),s=>s.charCodeAt(0)),password,
          async seed=>{
            const current=nativeWallet(seed,kind,"dual-v1");
            if(current.address!==record.address){current.lock();throw Error();}
            await remember(seed,scope,stored??JSON.stringify({kind,address:current.address,data:record.data})).catch(()=>{});
            return current;
          },kind);
        if(wallet.address!==record.address) throw Error();
        raw=JSON.stringify({kind,address:wallet.address,data:record.data});
      } else {
        if (!creating) throw Error();
        const seed = crypto.getRandomValues(new Uint8Array(32));
        try {
          const data = btoa(String.fromCharCode(...await encryptPqcSeed(seed,password,kind)));
          wallet = nativeWallet(seed,kind,"dual-v1");
          raw = JSON.stringify({kind,address:wallet.address,data});
          await remember(seed,scope,raw).catch(()=>{});
        } finally {seed.fill(0);}
      }
      if (localRecord()!==stored || (!stored && localStorage.getItem(vaultKey)!==null)) throw Error();
      if(!stored) localStorage.setItem(vaultKey,raw);
      open(wallet);
    } catch {
      wallet?.lock();
      setError(tr("Check your password, backup and browser storage.","请检查密码、备份文件及浏览器存储权限。"));
    } finally {setBusy(false);pending(false);}
  }
  return <form onSubmit={e=>{e.preventDefault();void submit();}}>
    <section className="native-connect">
      <div className="local-algorithm"><ShieldCheck size={22}/>ML-DSA-65</div>
      {stored?<strong>{tr("Unlock wallet","解锁钱包")}</strong>:<SegmentedControl ariaLabel={tr("Wallet","钱包")} value={mode}
        onValueChange={v=>{if(!busy){setMode(v);setFile(undefined);setPassword("");confirm("");setError("");}}}
        options={[{value:"create",label:tr("Create wallet","创建钱包")},{value:"import",label:tr("Import wallet","导入钱包")}]}/>}
      {!stored && !creating && <label className="native-file">{file?.name ?? tr("Select backup file","选择备份文件")}<input className="sr-only" type="file" accept=".json" disabled={busy} onChange={e=>setFile(e.target.files?.[0])}/></label>}
      <div className="vault-field">
        <label htmlFor="vault-password">{tr("Password","密码")}</label>
        <input id="vault-password" className="native-to" type="password" disabled={busy}
          aria-describedby={creating?"vault-length":undefined} aria-invalid={tooShort && !!password}
          autoComplete={creating?"new-password":"current-password"} value={password}
          onChange={e=>{setPassword(e.target.value);setError("");}}/>
        {creating && <FieldMessage id="vault-length" error={tooShort && password?requirement:null}>{requirement}</FieldMessage>}
      </div>
      {creating && <div className="vault-field">
        <label htmlFor="vault-confirm">{tr("Confirm password","确认密码")}</label>
        <input id="vault-confirm" type="password" className="native-to" autoComplete="new-password"
          aria-invalid={mismatch} aria-describedby={mismatch?"vault-mismatch":undefined}
          disabled={busy} value={confirmation} onChange={e=>{confirm(e.target.value);setError("");}}/>
        {mismatch && <FieldMessage id="vault-mismatch" error={tr("Passwords do not match.","两次输入的密码不一致。")}/>}
      </div>}
      {error && <StatusPanel tone="error">{error}</StatusPanel>}
      <button type="submit" className="jam-open" disabled={!canSubmit}>{busy?"…":stored?tr("Unlock","解锁"):creating?tr("Create wallet","创建钱包"):tr("Import","导入")}</button>
      <p>{tr("DevNet only. Keep an encrypted backup and your password.","仅限开发网。请妥善保存加密备份和密码。")}</p>
    </section>
  </form>;
}

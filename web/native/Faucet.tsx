import {Orbit} from "./Orbit.js";
import { useEffect, useState } from "react";
import { Droplet } from "lucide-react";
import type { nativeGateway } from "@jamscript/client/native";
import { ActionButton } from "../src/components/ActionButton.js";
import { useI18n } from "../src/i18n/I18nProvider.js";

export function Faucet({browserEnabled,writable,gateway,account,onPaid,scope}:{
  browserEnabled:boolean; writable:boolean; gateway: ReturnType<typeof nativeGateway>; account?:string; onPaid:()=>void; scope:string;
}) {
  const {language} = useI18n();
  const tr=(en:string,zh:string)=>language==="zh-Hans"?zh:en;
  const key="jam.faucet."+scope;
  const [prior]=useState(()=>localStorage.getItem(key+".address"));
  const [target,setTarget]=useState(account??prior??"");
  const [id,setId]=useState(()=>prior && prior===target ? localStorage.getItem(key)??"" : "");
  const [note,setNote]=useState("");
  const [busy,setBusy]=useState(false);
  const [confirmed,setConfirmed]=useState(false);
  const valid=(/^0x(00|05)[a-f0-9]{62}$/.test(target) || (browserEnabled && /^0x(03|04)[a-f0-9]{62}$/.test(target))) && !/^0x..0{62}$/.test(target);
  useEffect(()=>{
    if(!id) return;
    let cancelled=false;
    let timer:number;
    let attempts=0;
    async function poll(){
      try {
        const r=await gateway.status(id);
        if(cancelled) return;
        if(r.state==="finalized" || r.state==="committed"){
          setBusy(false);
          setConfirmed(!!r.wroteState);
          setNote(r.wroteState?tr("100 DOT sent","已发放 100 DOT"):tr("No transfer","未发生转账"));
          if(r.wroteState) onPaid();
          return;
        }
        if(r.state==="rejected" || r.state==="failed") {setBusy(false);setNote(tr("Rejected","已拒绝"));return;}
      } catch { if(cancelled) return; }
      if(++attempts>=60){
        setBusy(false);
        setNote(tr("Confirmation pending. Check again with the same address.","等待确认，请用同一地址重新查询。"));
      } else timer=window.setTimeout(poll,3000);
    }
    void poll();
    return ()=>{cancelled=true;window.clearTimeout(timer);};
  },[id]);
  async function claim(){
    if(!writable || !valid || busy) return;
    setBusy(true);setId("");setConfirmed(false);setNote("");
    try {
      await gateway.service();
      const res=await fetch("/v1/faucet",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({address:target})});
      const reply=await res.json();
      if(res.status===429){
        setNote(tr("Next claim · ","下次领取 · ")+new Date(reply.retryAt*1000).toLocaleString());
      } else if(reply.error==="pending" && reply.id && target===localStorage.getItem(key+".address") && reply.id===localStorage.getItem(key)){
        setId(reply.id);setNote(tr("Waiting for confirmation…","等待确认…"));
        return;
      } else if(reply.error==="empty"){
        setNote(tr("Faucet empty","水龙头余额不足"));
      } else if(res.ok && /^[0-9a-f]{64}$/.test(reply.id)){
        localStorage.removeItem(key);
        localStorage.setItem(key+".address",target);
        localStorage.setItem(key,reply.id);
        setId(reply.id);setNote(tr("Waiting for confirmation…","等待确认…"));
        return;
      } else setNote(tr("Network busy. Retry shortly.","网络繁忙，请稍后重试。"));
    } catch {setNote(tr("Check again with the same address.","请用同一地址重新查询。"));}
    setBusy(false);
  }
  return <section className="jam-faucet">
    <div className="drop-banner"><Orbit/><span><Droplet size={17}/>{tr("DevNet faucet","开发网水龙头")}</span><strong>100 DOT</strong></div>
    <label>{tr("Recipient address","接收地址")}
      <input className="native-to" placeholder="0x…" value={target} disabled={busy}
        onChange={e=>{setTarget(e.target.value.trim().toLowerCase());setId("");setNote("");setConfirmed(false);}}/>
    </label>
    <small>{tr("100 DOT per wallet every 24 hours on this DevNet.","每个钱包每 24 小时可领取 100 DOT，仅限开发网。")}</small>
    <ActionButton fullWidth loading={busy} disabled={!writable || !valid} variant="primary" onClick={claim}>{tr("Claim DOT","领取 DOT")}</ActionButton>
    {(note||id) && <div role="status" className="native-receipt" data-paid={confirmed}>{note}<code>{id}</code></div>}
  </section>;
}

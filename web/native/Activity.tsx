import {useEffect,useState} from "react";
import type {NativeStatus} from "@jamscript/client/native";
import {CopyableValue} from "../src/components/CopyableValue.js";
import {useI18n} from "../src/i18n/I18nProvider.js";
import "./activity.css";

export function ActivityRow({id,api,archived}:{
  id:string;api:{status:(id:string)=>Promise<NativeStatus>};archived:boolean;
}){
  const {language}=useI18n();
  const tr=(en:string,zh:string)=>language==="zh-Hans"?zh:en;
  const [result,setResult]=useState<(NativeStatus&{committedAt?:number})|null>();
  useEffect(()=>{
    let active=true;
    let timer:number;
    async function update(){
      const receipt=await api.status(id).catch(()=>null);
      if(!active)return;
      setResult(receipt);
      if(!receipt || ["queued","submitted","unknown"].includes(receipt.state)){
        timer=window.setTimeout(update,5000);
      }
    }
    void update();
    return ()=>{active=false;window.clearTimeout(timer);};
  },[id,api]);

  const settled=result?.state==="committed" || result?.state==="finalized";
  const failed=result?.state==="failed" || result?.state==="rejected";
  let label=tr("Checking…","查询中…");
  if(result===null || result?.state==="unknown")label=tr("Unavailable","状态暂不可用");
  if(result?.state==="queued" || result?.state==="submitted")label=tr("Pending","待确认");
  if(failed)label=result?.state==="rejected"?tr("Rejected","已拒绝"):tr("Failed","失败");
  if(settled)label=result.wroteState?tr("Confirmed","已确认"):tr("No changes","未生效");

  return <tr className="native-activity-row">
    <td><CopyableValue value={id} layout="inline"/>
      {archived && <small className="activity-archive">{tr("Previous deployment","上个版本")}</small>}
    </td>
    <td className="activity-time">
      {result?.committedAt ? <time dateTime={new Date(result.committedAt*1000).toISOString()}>
        {new Date(result.committedAt*1000).toLocaleString(language,{dateStyle:"medium",timeStyle:"short"})}
      </time> : "—"}
    </td>
    <td className="activity-result">
      <span data-state={settled && result.wroteState?"success":failed || settled?"error":"pending"} className="activity-status">{label}</span>
    </td>
  </tr>;
}

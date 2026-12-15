import type {ReactNode} from "react";
import {ArrowLeft,ChevronRight,Droplets,RefreshCw} from "lucide-react";
import {ActionButton} from "../src/components/ActionButton.js";
import {SegmentedControl} from "../src/components/SegmentedControl.js";
import {SelectField} from "../src/components/SelectField.js";
import {useI18n} from "../src/i18n/I18nProvider.js";
import {formatUnits} from "../../sdk/src/amount.js";
import {Market,type Pool} from "./Market.js";
import "./pools.css";

type Base={key:string;symbol:string;decimals:number;assetId:string};
export function suffix(a:Base){return a.key==="dot"?"":a.symbol;}
type Props={
  swap:boolean; search:string; bases:Base[]; pools:Record<string,Pool>; icon:(key:string)=>ReactNode;
  connected:boolean; busy:boolean; writable:boolean; balance:(key:string)=>bigint;
  refresh:()=>void; connect:()=>void; review:(name:string,args:Record<string,bigint>,summary:string)=>void;
  navigate:(route:"swap"|"liquidity",query?:string)=>void;
};
export function Pools(props:Props){
  const {language,t}=useI18n();
  const tr=(en:string,zh:string)=>language==="zh-Hans"?zh:en;
  const {swap,search,bases,pools,icon,connected,busy,connect,navigate,refresh}=props;
  const params=new URLSearchParams(search);
  const mine=params.get("view")==="mine";
  const selected=bases.find(a=>a.key===params.get("pool"));
  const positions=bases.filter(a=>pools[a.key]?.shares>0n);
  const list=mine?positions:bases;
  const loaded=bases.every(a=>!!pools[a.key]);
  const all=tr("All pools","全部池"), my=tr("My positions","我的仓位");
  const fmt=(v:bigint)=>Number(formatUnits(v,4)).toLocaleString(language,{maximumFractionDigits:4});
  const pair=(a:Base)=><span className="pool-pair"><span>{icon(a.key)}{icon("usdt")}</span>{a.symbol} / USDT</span>;
  const view=mine?"?view=mine":"";
  if(swap || selected){
    const base=selected??bases[0];
    const selector=<SelectField id="market-pair" aria-label={tr("Trading pair","交易对")} disabled={busy}
          value={base.key} onValueChange={key=>navigate(swap?"swap":"liquidity","?pool="+key+(!swap && mine?"&view=mine":""))}
          options={bases.map(a=>({value:a.key,textValue:a.symbol+" / USDT",label:pair(a)}))}/>;
    return <>
      <div className="page page--narrow pair-bar">
        {!swap && <button className="pool-back" onClick={()=>navigate("liquidity",view)}><ArrowLeft size={17}/>{mine?my:all}</button>}
        {swap && selector}
      </div>
      <Market selector={selector} key={base.key+String(swap)} {...props} symbol={base.symbol} pool={pools[base.key]}
        dot={props.balance(base.key)/10n**BigInt(base.decimals-4)} usdt={props.balance("usdt")/100n}
        review={(name,args,summary)=>props.review(name+suffix(base),args,summary)}/>
    </>;
  }
  return <section className="page pools-page">
    <div className="pools-tools">
      <SegmentedControl ariaLabel={t("common.liquidity")} value={mine?"mine":"all"}
        onValueChange={v=>navigate("liquidity",v==="mine"?"?view=mine":"")}
        options={[{value:"all",label:all+" · "+bases.length},{value:"mine",label:my+(connected && loaded?" · "+positions.length:"")}]}/>
      <button className="sync" aria-label={tr("Refresh","刷新")} disabled={busy} onClick={refresh}><RefreshCw size={16}/></button>
    </div>
    {mine && (!connected || !list.length) ? <div className="card pools-empty">
      <Droplets size={32}/>
      <strong>{!connected?tr("Connect to view your positions","连接钱包查看仓位"):!loaded?tr("Loading positions…","正在读取仓位…"):tr("No open positions","暂无流动性仓位")}</strong>
      <ActionButton variant="primary" disabled={connected && !loaded} onClick={connected?()=>navigate("liquidity"):connect}>
        {connected?tr("Browse pools","浏览全部池"):t("common.connect")}</ActionButton>
    </div>:<div className="card pool-list">
      <div className="pool-line pool-columns"><span>{tr("Pool","流动性池")}</span>
        <span>{mine?tr("My share","我的份额"):tr("Price (USDT)","价格 (USDT)")}</span>
        <span>{mine?tr("My pooled assets","我的池内资产"):tr("Pool reserves","池内储备")}</span><span/></div>
      {list.map(a=>{
        const p=pools[a.key];
        const part=(v:bigint)=>mine?v*p.shares/p.supply:v;
        const owned=p?.shares>0n;
        const percent=owned?Number(p.shares*1000000n/p.supply)/10000:0;
        const action=owned?tr("Manage","管理"):tr("Add liquidity","添加流动性");
        const detail=()=>navigate("liquidity","?pool="+a.key+(mine?"&view=mine":""));
        return <div className="pool-line pool-entry" data-pool={a.key} key={a.key}>
          <button className="pool-name" onClick={detail}>{pair(a)}
            <small>{tr("Fee","手续费")} 0.3%{!mine && owned && <em>{tr("In position","已持有")}</em>}</small>
          </button>
          <div className="pool-price">{!p?"—":mine?<><strong>{fmt(p.shares)} LP</strong><small>{percent?percent+"%":"<0.0001%"}</small></>:<><strong>{fmt(p.y*10000n/p.x)}</strong><small>USDT</small></>}</div>
          <div className="pool-amounts">{p?<><span>{fmt(part(p.x))} {a.symbol}</span><span>{fmt(part(p.y))} USDT</span></>:"—"}</div>
          <div className="pool-actions">
            {!mine && <ActionButton size="small" onClick={()=>navigate("swap","?pool="+a.key)}>{t("common.swap")}</ActionButton>}
            <ActionButton size="small" icon={ChevronRight} iconPosition="end" onClick={detail}>{action}</ActionButton>
          </div>
        </div>;
      })}
    </div>}
  </section>;
}

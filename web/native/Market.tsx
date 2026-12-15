import {useState,type ReactNode} from "react";
import {ArrowDownUp,RefreshCw} from "lucide-react";
import {AssetAmountInput} from "../src/components/AssetAmountInput.js";
import {ActionButton} from "../src/components/ActionButton.js";
import {SegmentedControl} from "../src/components/SegmentedControl.js";
import {useI18n} from "../src/i18n/I18nProvider.js";
import {formatUnits,parseUnits} from "../../sdk/src/amount.js";

export type Pool = {x:bigint;y:bigint;supply:bigint;shares:bigint};
const show=(n:bigint)=>formatUnits(n,4);
const cap=4000000000n;
export function Market({selector,symbol,swap,pool,icon,connected,busy,writable,dot,usdt,refresh,connect,review}:{
  selector:ReactNode;symbol:string;swap:boolean;pool?:Pool;icon:(key:string)=>ReactNode;connected:boolean;busy:boolean;writable:boolean;
  dot:bigint;usdt:bigint;refresh:()=>void;connect:()=>void;
  review:(action:string,args:Record<string,bigint>,summary:string)=>void;
}){
  const {language,t}=useI18n();
  const tr=(en:string,zh:string)=>language==="zh-Hans"?zh:en;
  const [reverse,flip]=useState(false);
  const [amount,set]=useState("");
  const [mode,change]=useState("add");
  const remove=!swap && mode==="remove";
  const {x,y,supply,shares}=pool??{x:0n,y:0n,supply:0n,shares:0n};
  const direction=reverse && swap;
  const input=direction?"USDT":symbol,output=direction?symbol:"USDT";
  const a=direction?y:x,b=direction?x:y;
  const balance=direction?usdt:dot;
  let n=0n;
  try{ n=parseUnits(amount,4); }catch{}
  const net=n*997n/1000n;
  const out=a && net>0n?b*net/(a+net):0n;
  const lp=remove?n:x?n*supply/x:0n;
  const round=remove?0n:supply-1n;
  const dx=supply?(x*lp+round)/supply:0n,dy=supply?(y*lp+round)/supply:0n;
  const maximum=remove?shares:balance;
  const valid=!!pool && n>0n && n<=maximum && (swap?out>0n && a+n<=cap:
    dx>0n && dy>0n && (remove?lp<supply:dy<=usdt && lp+supply<=cap && dx+x<=cap && dy+y<=cap));
  const title=swap?t("common.swap"):remove?tr("Remove liquidity","移除流动性"):tr("Add liquidity","添加流动性");
  const pair=(key:string)=><strong className="market-token">{icon(key.toLowerCase())}{key}</strong>;
  function confirm(){
    if(swap)review("swap",{direction:direction?1n:0n,amount:n,minimum:out},show(n)+" "+input+" → "+show(out)+" "+output);
    else {
      const coins=show(dx)+" "+symbol+" + "+show(dy)+" USDT";
      const units=show(lp)+" "+symbol+"/USDT LP";
      if(remove)review("removeLiquidity",{shares:lp,minDot:dx,minUsdt:dy},units+" → "+coins);
      else review("addLiquidity",{shares:lp,maxDot:dx,maxUsdt:dy},coins+" → "+units);
    }
  }
  return <section className="page page--narrow swap-page">
    <div className={"card swap-card market"+(swap?"":" liquidity-detail")}>
      <div className="market-heading">{swap?<strong>{input+" → "+output}</strong>:selector}
        <ActionButton size="small" aria-label={tr("Refresh","刷新")} icon={RefreshCw} disabled={busy} onClick={refresh}>{swap?tr("Refresh","刷新"):null}</ActionButton></div>
      {!swap && <>
        <div className="market-stats"><span>{tr("Pool reserves","池内储备")}</span><strong>{pool?<><span>{show(x)} {symbol}</span> · <span>{show(y)} USDT</span></>:"—"}</strong>
        {connected && <><span>{tr("My position","我的仓位")}</span><strong>{connected && pool?show(shares)+" LP · "+Number(shares*1000000n/supply)/10000+"%":"—"}</strong></>}</div>
        <SegmentedControl ariaLabel={t("common.liquidity")} options={[{value:"add",label:tr("Add","添加")},{value:"remove",label:tr("Remove","移除")}]}
          value={mode} onValueChange={v=>{change(v);set("");}}/>
      </>}
      <AssetAmountInput id="market-in" selector={remove?<strong className="market-token">LP</strong>:pair(input)}
        ariaLabel={t("common.amount")} amount={amount} onAmountChange={set} disabled={busy}
        label={remove?tr("LP shares","LP 份额"):tr("You pay","支付")}
        balance={connected?tr("Balance ","余额 ")+show(maximum):undefined}
        onMax={connected?()=>set(show(maximum)):undefined}/>
      {swap && <div className="swap-direction-row"><button className="swap-direction" aria-label={t("ui.switchAssets")}
        disabled={busy} onClick={()=>{flip(!reverse);set("");}}><ArrowDownUp size={18}/></button></div>}
      {!remove && <AssetAmountInput id="market-out" selector={pair(output)} readOnly
        amount={n>0n?show(swap?out:dy):""} label={swap?tr("You receive","收到"):tr("Paired amount","配对数量")} ariaLabel={output}/>}
      {swap?<p className="swap-rate">{a?"1 "+input+" ≈ "+show(b*10000n/a)+" "+output+" · ":""}{tr("Fee","手续费")} 0.3%</p>:
        <div className="pool-quote" aria-live="polite"><span>{tr("You receive","预计获得")}</span>
          <strong>{!pool || n<=0n?"—":remove?show(dx)+" "+symbol+" + "+show(dy)+" USDT":show(lp)+" "+symbol+"/USDT LP"}</strong></div>}
      {connected && amount && !valid && <small role="alert">{n<=0n?tr("Enter a positive amount with up to 4 decimals.","请输入正数，最多四位小数。"):
        n>maximum || (!swap && !remove && dy>usdt)?tr("Insufficient balance","余额不足"):tr("Amount outside pool limits","数量超出池子限制")}</small>}
      <ActionButton fullWidth variant="primary" disabled={connected && (!valid || !writable || busy)} onClick={connected?confirm:connect}>
        {connected?title:t("common.connect")}
      </ActionButton>
    </div>
  </section>;
}

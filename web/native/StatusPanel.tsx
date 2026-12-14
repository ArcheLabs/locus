import type {PropsWithChildren} from "react";
import {CircleAlert,Info,WifiOff} from "lucide-react";

export function StatusPanel({tone,children}:PropsWithChildren<{tone:"warning"|"error"|"info"}>){
  const Icon=tone==="warning"?WifiOff:tone==="error"?CircleAlert:Info;
  return <div className="native-status-panel" data-tone={tone} role={tone==="error"?"alert":"status"}>
    <Icon size={18} aria-hidden="true"/>
    <div>{children}</div>
  </div>;
}

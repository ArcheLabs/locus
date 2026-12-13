import { ArrowLeftRight, Coins, Droplet, Droplets, History, Send } from "lucide-react";
import { SiGithub } from "react-icons/si";
import { SettingsButton } from "./SettingsPanel.js";
import { LOCUS_GITHUB_URL, ARCHELABS_X_URL, MINI_GENESIS_URL } from "../navigation/links.js";
import { pathForRoute, type AppRoute } from "../navigation/routes.js";
import { useI18n } from "../i18n/I18nProvider.js";

export function Sidebar({page,visibleRoutes,navigateToPage}: {
  page: AppRoute;
  visibleRoutes: AppRoute[];
  navigateToPage: (page: AppRoute) => void;
}) {
  const {t,language} = useI18n();
  return (
      <aside className="sidebar">
        <a className="brand" href={pathForRoute("assets", import.meta.env.BASE_URL)} aria-label={t("common.home")} onClick={(event) => { event.preventDefault(); navigateToPage("assets"); }}>Locus</a>
        <nav aria-label={t("common.primaryNavigation")}>
          {visibleRoutes.map((entry) => (
            <button type="button" className={page === entry || (entry === "liquidity" && page === "liquidity-new") ? "nav-item active" : "nav-item"} key={entry} aria-current={page === entry || (entry === "liquidity" && page === "liquidity-new") ? "page" : undefined} onClick={() => navigateToPage(entry)}>
              <span className="nav-icon" aria-hidden="true">{entry === "faucet" ? <Droplet size={17}/> : entry === "send" ? <Send size={17} /> : entry === "assets" ? <Coins size={17} /> : entry === "swap" ? <ArrowLeftRight size={17} /> : entry === "liquidity" ? <Droplets size={17} /> : <History size={17} />}</span><span className="nav-label">{entry==="faucet" ? (language==="zh-Hans"?"水龙头":"Faucet") : t(`common.${entry === "liquidity-new" ? "liquidity" : entry}` as "common.assets" | "common.send" | "common.swap" | "common.liquidity" | "common.activity")}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-footer-row">
            <nav className="sidebar-social-links" aria-label={t("common.links")}>
              <a href={LOCUS_GITHUB_URL} target="_blank" rel="noopener noreferrer" aria-label={t("common.github")} title={t("common.github")}><SiGithub size={18} aria-hidden="true" /></a>
              <a href={ARCHELABS_X_URL} target="_blank" rel="noopener noreferrer" aria-label={t("common.onX")} title={t("common.onX")}><span aria-hidden="true">𝕏</span></a>
              <a className="sidebar-mini-link" href={MINI_GENESIS_URL} target="_blank" rel="noopener noreferrer" aria-label={t("common.mini")} title={t("common.mini")}><span className="sidebar-mini-mark">$MINI</span></a>
            </nav>
            <SettingsButton />
          </div>
        </div>
      </aside>
  );
}

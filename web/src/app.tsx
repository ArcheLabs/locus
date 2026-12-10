import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import Skeleton from "react-loading-skeleton";
import "react-loading-skeleton/dist/skeleton.css";
import { formatLocusId, formatUnits, ownershipKey, parseUnits, toHex, type LocusClient, type Ownership } from "@archelabs/locus";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, CirclePlus, Coins, Droplets, History, List, ListFilter, RefreshCw, Search, Send, Shapes, Sparkles, TrendingUp, X } from "lucide-react";
import { SiGithub } from "react-icons/si";
import { useNetwork } from "./network/NetworkProvider.js";
import { loadAssetBalance, loadAssetIds, loadAssetMetadataForId, loadCuratedCatalog, displayAmount, displayAssetAmount, formatAssetListAmount, type AssetMetadata, type AssetView, type CuratedCatalog } from "./locus/assets.js";
import { type LiquidityScope } from "./locus/liquidity/liquidityTypes.js";
import { LiquidityPage } from "./locus/liquidity/LiquidityPage.js";
import { SwapPage } from "./locus/swap/SwapPage.js";
import { poolListError, poolListQueryKey } from "./locus/pools/poolQueries.js";
import { assetBalanceQueryKey, assetIdsQueryKey, assetMetadataQueryKey, assetQueryRetry, assetQueryRetryDelay } from "./locus/assetQueries.js";
import { attachAssetBalances, keepAssetRowsForScope } from "./locus/assetCache.js";
import { resolveRecipient, detectRecipientType, type RecipientType } from "./locus/recipients.js";
import { transferAndWait, type SendState } from "./locus/transaction.js";
import { applyLifecycleUpdate, currentOperationScope, createPendingOperationTracker, pendingOperationsForScope, unresolvedOperationsForScope, updatePendingOperation } from "./locus/pendingOperations.js";
import { useSession } from "./session/SessionProvider.js";
import { authorizationWaitMessage as getAuthorizationWaitMessage, canPerformAuthorizedAction as checkActionAuthorization } from "./session/actionAuthorization.js";
import { connectBrowserSession, connectEvmProvider, restoreBrowserSession, watchBrowserSession } from "./session/connectors.js";
import { activeSessionKind, markSessionDisconnected, setActiveSessionKind } from "./session/sessionPersistence.js";
import { EvmSessionBridge } from "./session/EvmSessionBridge.js";
import { ConnectDialog } from "./session/ConnectDialog.js";
import { PolkadotAccountSwitchDialog } from "./session/PolkadotAccountSwitchDialog.js";
import { switchPolkadotSession } from "./session/polkadotSession.js";
import { CreateAssetDialog, ReceiveDialog, ReviewDialog } from "./locus/dialogs.js";
import { AssetPicker } from "./locus/AssetPicker.js";
import { Modal } from "./components/Modal.js";
import { AccountMenu } from "./components/AccountMenu.js";
import { MobileNavigation } from "./components/MobileNavigation.js";
import { SettingsButton } from "./components/SettingsPanel.js";
import { ActionButton } from "./components/ActionButton.js";
import { GlobalNotifications, type GlobalTransactionNotice } from "./components/GlobalNotifications.js";
import { GlobalNotificationProvider } from "./components/GlobalNotificationContext.js";
import { FieldMessage } from "./forms/FieldMessage.js";
import { ResponsiveSelect } from "./components/ResponsiveSelect.js";
import { SegmentedControl } from "./components/SegmentedControl.js";
import { AssetIcon } from "./components/AssetIcon.js";
import { AssetAmountInput } from "./components/AssetAmountInput.js";
import { AssetBalanceStatus } from "./components/AssetBalanceStatus.js";
import { CopyableValue } from "./components/CopyableValue.js";
import { pathForRoute, routeFromPath, type AppRoute } from "./navigation/routes.js";
import { readStoredMatrixSession, restoreMatrixSession, connectMatrixTokenSession, signOutMatrixSession, type MatrixConnected, type MatrixConnectionState } from "./matrix/MatrixConnector.js";
import { matrixStateRequiresUserInteraction } from "./matrix/MatrixInteraction.js";
import { resolveMatrixRecipient } from "./matrix/MatrixRecipientResolver.js";
import { completeMatrixAuthCallback, hasMatrixAuthCallback, revokeMatrixOAuthSession, type MatrixOAuthSession } from "./matrix/MatrixOAuth.js";
import { useAppKit, useAppKitAccount, useAppKitProvider, useDisconnect } from "@reown/appkit/react";
import type { Eip1193Provider } from "@jamscript/client";
import type { SessionKind } from "./session/types.js";
import { OwnershipInput } from "./locus/OwnershipInput.js";
import { LOCUS_GITHUB_URL, ARCHELABS_X_URL, MINI_GENESIS_URL } from "./navigation/links.js";
import { useI18n } from "./i18n/I18nProvider.js";
import { resolveAssetBalanceUiState } from "./i18n/i18nLogic.js";
import { validatePositiveAmount, validateRecipientText } from "./forms/validation.js";
import { knownActionErrorMessage } from "./errors/normalizeError.js";
import { activityFilters, BROWSER_LOCAL_ACTIVITY_CAPABILITIES, includeActivityItem } from "./activity/activityTypes.js";

type Page = AppRoute;
type DemoAsset = { symbol: string; name: string; balance: bigint; decimals: number; value: string; color: string };
type ActivityItem = { transactionId?: string } & (
  | { kind?: "transfer"; direction: "sent" | "received"; asset: string; recipient: string; amount: string }
  | { kind: "swap"; assetIn: string; assetOut: string; amountIn: string; amountOut: string }
);
type MatrixRecipientState =
  | { status: "idle" }
  | { status: "resolving"; userId: string; scope: string }
  | { status: "resolved"; userId: string; scope: string; ownership: import("@archelabs/locus").Ownership }
  | { status: "unavailable" | "key-changed" | "error"; userId: string; scope: string; message: string };
const MATRIX_RECIPIENT_DEBOUNCE_MS = 400;

function isCompleteMatrixUserId(value: string): boolean {
  const match = /^@[^:\s/]+:(?:\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9.-]+)(?::([0-9]{1,5}))?$/.exec(value);
  if (!match) return false;
  if (match[1] !== undefined) {
    const port = Number(match[1]);
    if (port < 1 || port > 65535) return false;
  }
  return true;
}

const demoAssets: DemoAsset[] = [
  { symbol: "DOT", name: "Dot Token", balance: 12450n, decimals: 0, value: "≈ $623.40", color: "#247eaa" },
  { symbol: "MINI", name: "Mini Token", balance: 2400n, decimals: 0, value: "≈ $240.00", color: "#8555df" },
  { symbol: "USDX", name: "Dollar Token", balance: 1250n, decimals: 0, value: "≈ $1,250.00", color: "#18a56b" },
  { symbol: "NOTE", name: "Note Token", balance: 340n, decimals: 0, value: "≈ $29.10", color: "#7c8798" },
];

function sessionActivityKey(networkId: string, owner: string): string {
  return `locus.activity.v1.${networkId}.${owner}`;
}

function activityAmount(amount: string, asset: string): string {
  const value = amount.trim();
  const unit = ` ${asset}`;
  return value.toLowerCase().endsWith(unit.toLowerCase()) ? value.slice(0, -unit.length).trimEnd() : value;
}

function matrixRestoreMessage(connected: MatrixConnected): string {
  if (connected.state === "TRUST_CHECKING" || connected.state === "AUTHENTICATED" || connected.state === "DEVICE_KEYS_READY") return "Signing in.";
  if (connected.state === "TRUST_UNKNOWN") return "Verifying device…";
  if (connected.state === "RELOGIN_REQUIRED") return "The Matrix session must be signed in again.";
  return "Verify this device from a Matrix device where you are already signed in.";
}

export function App() {
  const { t, text } = useI18n();
  const network = useNetwork();
  const { session, setSession, clearSession, lifecycle, restoreError, finishRestore, access, retryAuthorization } = useSession();
  const networkMode = network.mode === "network";
  const [page, setPage] = useState<Page>(() => routeFromPath(window.location.pathname, import.meta.env.BASE_URL));
  const [liquidityTab, setLiquidityTab] = useState<"pools" | "positions">(() => new URLSearchParams(window.location.search).get("tab") === "positions" ? "positions" : "pools");
  const [demoAssetIndex, setDemoAssetIndex] = useState(0);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [detailAsset, setDetailAsset] = useState<AssetView | DemoAsset | null>(null);
  const [search, setSearch] = useState("");
  const [assetSearch, setAssetSearch] = useState("");
  const [recipientType, setRecipientType] = useState<RecipientType>("matrix");
  const [recipient, setRecipient] = useState("");
  const [matrixRecipientState, setMatrixRecipientState] = useState<MatrixRecipientState>({ status: "idle" });
  const [amount, setAmount] = useState("");
  const [typeOpen, setTypeOpen] = useState(false);
  const [assetPickerOpen, setAssetPickerOpen] = useState(false);
  const [filter, setFilter] = useState<"all" | "sent" | "swap">("all");
  const [assetFilter, setAssetFilter] = useState<"all" | "crypto" | "equities" | "custom">("all");
  const ephemeralNoticeSequence = useRef(0);
  const [transactionNotices, setTransactionNotices] = useState<GlobalTransactionNotice[]>([]);
  const dismissedAuthorizationNotices = useRef(new Set<string>());
  const currentAuthorizationNoticeId = useRef("");
  const lastAuthorizationNoticeState = useRef("");
  const publishTransactionNotice = useCallback((notice: GlobalTransactionNotice) => {
    setTransactionNotices((current) => [...current.filter((item) => item.id !== notice.id), notice]);
  }, []);
  const clearTransactionNotice = useCallback((id: string) => {
    setTransactionNotices((current) => current.some((item) => item.id === id)
      ? current.filter((item) => item.id !== id)
      : current);
  }, []);
  const dismissGlobalNotice = useCallback((id: string) => {
    if (id.startsWith("matrix-account-authorization:")) dismissedAuthorizationNotices.current.add(id);
    clearTransactionNotice(id);
  }, [clearTransactionNotice]);
  const [sendState, setSendState] = useState<SendState>({ status: "idle" });
  const [sendAttempted, setSendAttempted] = useState(false);
  const [recipientTouched, setRecipientTouched] = useState(false);
  const [amountTouched, setAmountTouched] = useState(false);
  const [sendFormError, setSendFormError] = useState("");
  const [sessionActivity, setSessionActivity] = useState<ActivityItem[]>([]);
  const [connectOpen, setConnectOpen] = useState(false);
  const [polkadotSwitchOpen, setPolkadotSwitchOpen] = useState(false);
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const [walletConnectPending, setWalletConnectPending] = useState<SessionKind | null>(null);
  const [evmConnectError, setEvmConnectError] = useState("");
  const [reviewOpen, setReviewOpen] = useState(false);
  const [receiveAsset, setReceiveAsset] = useState<AssetView | DemoAsset | null>(null);
  const [createAssetOpen, setCreateAssetOpen] = useState(false);
  const [pendingMatrixConnection, setPendingMatrixConnection] = useState<MatrixConnected | null>(null);
  const networkIdRef = useRef(network.networkId);
  const lastReadyServiceIdByNetwork = useRef(new Map<string, number>());
  const assetMetadataCache = useRef<{ scope: string; rows: AssetMetadata[] }>({ scope: "", rows: [] });
  const sessionRestoreAttempted = useRef(false);
  const sessionRestoreEpoch = useRef(0);
  const sessionRestoreAbort = useRef<AbortController | null>(null);
  const sessionRestoreTimeout = useRef<number | null>(null);
  const oauthCallbackAttempted = useRef(false);
  const provisionalMatrixAuth = useRef<MatrixOAuthSession | null>(null);
  const matrixAuthAbort = useRef<AbortController | null>(null);
  const { address: appKitAddress, isConnected: appKitEvmConnected } = useAppKitAccount({ namespace: "eip155" });
  const { walletProvider } = useAppKitProvider<Eip1193Provider>("eip155");
  const { open: openAppKit } = useAppKit();
  const { disconnect: disconnectAppKit } = useDisconnect();
  const sessionRef = useRef(session);
  const lifecycleRef = useRef(lifecycle);
  const evmBridgeRef = useRef<EvmSessionBridge | null>(null);
  sessionRef.current = session;
  lifecycleRef.current = lifecycle;
  const actionAuthorizationRef = useRef({
    networkMode,
    networkReady: network.status === "ready" && Boolean(network.locus && network.deployment)
      && (session?.kind !== "pqc" || (network.pqcScope !== null && session.pqcScope === network.pqcScope)),
    authorizationScopeKey: network.deployment ? `${network.networkId}:${network.deployment.genesisHash.toLowerCase()}:${network.deployment.serviceId}` : null,
    session,
    access,
  });
  actionAuthorizationRef.current = {
    networkMode,
    networkReady: network.status === "ready" && Boolean(network.locus && network.deployment),
    authorizationScopeKey: network.deployment ? `${network.networkId}:${network.deployment.genesisHash.toLowerCase()}:${network.deployment.serviceId}` : null,
    session,
    access,
  };

  function canPerformAuthorizedAction(): boolean {
    return checkActionAuthorization(actionAuthorizationRef.current);
  }

  function authorizationWaitMessage(): string {
    return getAuthorizationWaitMessage(actionAuthorizationRef.current);
  }
  if (!evmBridgeRef.current) {
    evmBridgeRef.current = new EvmSessionBridge({
      getSession: () => sessionRef.current,
      commitSession: (next) => {
        setSession(next);
        setWalletConnectPending(null);
        setEvmConnectError("");
        setConnectOpen(false);
      },
      clearSession,
      createSession: connectEvmProvider,
      onError: (error) => {
        setWalletConnectPending(null);
        setEvmConnectError("The EVM wallet did not finish connecting. Return to Locus and try again.");
        if (sessionRef.current?.kind === "evm" && error.message.startsWith("Could not switch account.")) notify(t("errors.walletSwitch"));
        if (lifecycleRef.current === "restoring") {
          evmBridgeRef.current?.cancelConnection();
          finishRestore("Could not restore the EVM session. It remains saved so you can retry.");
        }
      },
    });
  }
  const evmBridge = evmBridgeRef.current;
  networkIdRef.current = network.networkId;

  function navigateToPage(next: Page) {
    const url = new URL(window.location.href);
    url.pathname = pathForRoute(next, import.meta.env.BASE_URL);
    url.search = "";
    if (window.location.pathname !== url.pathname || window.location.search !== "") {
      window.history.pushState({ locusRoute: next }, "", url);
    }
    setPage(next);
    if (next === "liquidity") setLiquidityTab("pools");
  }

  function navigateToLiquidityNew(assetA?: string, assetB?: string) {
    const url = new URL(window.location.href);
    url.pathname = pathForRoute("liquidity-new", import.meta.env.BASE_URL);
    url.search = "";
    if (assetA && assetB) {
      url.searchParams.set("assetA", assetA);
      url.searchParams.set("assetB", assetB);
    }
    window.history.pushState({ locusRoute: "liquidity-new" }, "", url);
    setPage("liquidity-new");
  }

  function updateLiquidityTab(next: "pools" | "positions") {
    const url = new URL(window.location.href);
    url.pathname = pathForRoute("liquidity", import.meta.env.BASE_URL);
    if (next === "positions") url.searchParams.set("tab", "positions");
    else url.searchParams.delete("tab");
    if (url.pathname !== window.location.pathname || url.search !== window.location.search) {
      window.history.pushState({ locusRoute: "liquidity", liquidityTab: next }, "", url);
    }
    setPage("liquidity");
    setLiquidityTab(next);
  }

  useEffect(() => {
    const syncRoute = () => {
      const nextPage = routeFromPath(window.location.pathname, import.meta.env.BASE_URL);
      setPage(nextPage);
      setLiquidityTab(new URLSearchParams(window.location.search).get("tab") === "positions" ? "positions" : "pools");
    };
    window.addEventListener("popstate", syncRoute);
    return () => window.removeEventListener("popstate", syncRoute);
  }, []);

  const sessionOwner = session?.owner ?? null;
  const locus = useMemo<LocusClient | null>(() => network.locus?.withSession(session?.ownershipSession ?? null) ?? null, [network.locus, session]);
  const queryClient = useQueryClient();
  if (networkMode && network.status === "ready" && network.deployment) {
    lastReadyServiceIdByNetwork.current.set(network.networkId, network.deployment.serviceId);
  }
  const serviceId = network.deployment?.serviceId ?? lastReadyServiceIdByNetwork.current.get(network.networkId) ?? null;
  const currentAuthorizationScopeKey = network.deployment && serviceId !== null
    ? `${network.networkId}:${network.deployment.genesisHash.toLowerCase()}:${serviceId}`
    : null;
  const accountAuthorizationState = session?.kind === "matrix" && access?.scopeKey !== currentAuthorizationScopeKey
    ? "NOT_STARTED" as const
    : access?.authorization;
  const accountAuthorizationError = access?.scopeKey === currentAuthorizationScopeKey ? access?.error : "";
  const matrixAuthorizationNoticeId = session?.kind === "matrix" && access?.sessionGeneration && network.deployment && serviceId !== null
    ? `matrix-account-authorization:${access.sessionGeneration}:${session.connectionId}:${network.networkId}:${network.deployment.genesisHash.toLowerCase()}:${serviceId}`
    : "";
  const liquidityScopeRef = useRef<LiquidityScope>({
    networkId: network.networkId,
    serviceId,
    connectionId: session?.connectionId ?? null,
    ownerKey: sessionOwner ? toHex(ownershipKey(sessionOwner)).toLowerCase() : null,
  });
  liquidityScopeRef.current = {
    networkId: network.networkId,
    serviceId,
    connectionId: session?.connectionId ?? null,
    ownerKey: sessionOwner ? toHex(ownershipKey(sessionOwner)).toLowerCase() : null,
  };
  const isLiquidityScopeCurrent = (expected: LiquidityScope) => {
    const current = liquidityScopeRef.current;
    return current.networkId === expected.networkId
      && current.serviceId === expected.serviceId
      && current.connectionId === expected.connectionId
      && current.ownerKey === expected.ownerKey;
  };
  const assetQueriesEnabled = networkMode && network.status === "ready" && !!network.locus && serviceId !== null;
  const catalogQuery = useQuery({
    queryKey: ["locus", "asset-catalog", network.networkId],
    queryFn: () => loadCuratedCatalog(network.networkId),
    enabled: networkMode,
    staleTime: 5 * 60_000,
    retry: assetQueryRetry,
    retryDelay: assetQueryRetryDelay,
  });
  const catalogMatchesDeployment = !!catalogQuery.data
    && catalogQuery.data.network === network.networkId
    && catalogQuery.data.serviceId === serviceId
    && network.deployment?.genesisHash !== undefined
    && catalogQuery.data.genesisHash.toLowerCase() === network.deployment.genesisHash.toLowerCase();
  const poolsQuery = useQuery({
    queryKey: poolListQueryKey(network.networkId, serviceId),
    queryFn: () => network.locus!.listPools(),
    enabled: networkMode && network.status === "ready" && !!network.locus && serviceId !== null,
    staleTime: 5_000,
    retry: false,
  });
  const pools = poolsQuery.data ?? [];
  const poolsError = poolsQuery.error ? poolListError(poolsQuery.error) : "";
  const refreshPools = () => queryClient.invalidateQueries({ queryKey: poolListQueryKey(network.networkId, serviceId) });
  const visibleRoutes: Page[] = ["assets", "send", "swap", "liquidity", "activity"];
  const assetIdsQuery = useQuery({
    queryKey: assetIdsQueryKey(network.networkId, serviceId ?? 0),
    queryFn: () => loadAssetIds(network.locus!),
    enabled: assetQueriesEnabled,
    staleTime: 60_000,
    retry: assetQueryRetry,
    retryDelay: assetQueryRetryDelay,
  });
  const listedAssetIds = assetIdsQuery.data ?? [];
  const metadataQueries = useQueries({ queries: listedAssetIds.map((assetId) => {
    const assetIdHex = toHex(assetId).toLowerCase();
    return {
      queryKey: assetMetadataQueryKey(network.networkId, serviceId ?? 0, assetIdHex),
      queryFn: () => loadAssetMetadataForId(network.locus!, assetId, catalogQuery.data ?? null, network.networkId, network.deployment),
      enabled: assetQueriesEnabled,
      staleTime: 60_000,
      retry: assetQueryRetry,
      retryDelay: assetQueryRetryDelay,
    };
  }) });
  const assetScope = serviceId === null ? `${network.networkId}:unresolved` : `${network.networkId}:${serviceId}`;
  const incomingMetadata = metadataQueries.flatMap((query) => query.data ? [query.data] : []);
  assetMetadataCache.current = keepAssetRowsForScope(assetMetadataCache.current, assetScope, incomingMetadata);
  const stableMetadata = assetMetadataCache.current.rows;
  const balanceQueries = useQueries({ queries: sessionOwner ? stableMetadata.map((asset) => {
    const assetId = asset.assetId;
    const assetIdHex = asset.assetIdHex;
    return {
      queryKey: assetBalanceQueryKey(network.networkId, serviceId ?? 0, formatLocusId(sessionOwner), assetIdHex),
      queryFn: () => loadAssetBalance(network.locus!, assetId, sessionOwner),
      enabled: assetQueriesEnabled,
      staleTime: 15_000,
      retry: assetQueryRetry,
      retryDelay: assetQueryRetryDelay,
    };
  }) : [] });
  const balancesByAsset = new Map<string, bigint>();
  const balanceStateByAsset = new Map<string, "known" | "loading" | "failed" | "signed-out">();
  balanceQueries.forEach((query, index) => {
    const asset = stableMetadata[index];
    if (!asset) return;
    if (query.data !== undefined) {
      balancesByAsset.set(asset.assetIdHex.toLowerCase(), query.data);
    }
    balanceStateByAsset.set(asset.assetIdHex.toLowerCase(), resolveAssetBalanceUiState({
      hasSession: Boolean(sessionOwner),
      hasData: query.data !== undefined,
      enabled: assetQueriesEnabled,
      fetching: query.isLoading || query.isFetching,
    }));
  });
  const assets = useMemo(() => attachAssetBalances(stableMetadata, balancesByAsset, sessionOwner !== null), [balanceQueries, metadataQueries, sessionOwner, stableMetadata]);
  const assetsLoading = networkMode && assets.length === 0 && (assetIdsQuery.isLoading || (listedAssetIds.length > 0 && metadataQueries.some((query) => query.isLoading)));
  const assetsError = assetIdsQuery.error
    ? "Unable to load asset details."
    : listedAssetIds.length > 0 && metadataQueries.every((query) => query.isError) && assets.length === 0
      ? "Unable to load asset details."
      : "";
  function getAssetBalanceState(asset: AssetView): "known" | "loading" | "failed" | "signed-out" {
    if (asset.balance !== null) return "known";
    return !sessionOwner ? "signed-out" : balanceStateByAsset.get(asset.assetIdHex.toLowerCase()) ?? "failed";
  }
  const refreshAssets = () => queryClient.invalidateQueries({ queryKey: ["locus", "assets"] });

  useEffect(() => evmBridge.start(window, document), [evmBridge]);
  useEffect(() => { evmBridge.updateAppKit(walletProvider, appKitAddress); }, [appKitAddress, evmBridge, walletProvider]);

  useEffect(() => {
    if (lifecycle !== "restoring") return;
    sessionRestoreTimeout.current = window.setTimeout(() => {
      if (lifecycleRef.current !== "restoring") return;
      sessionRestoreEpoch.current += 1;
      evmBridge.cancelConnection();
      sessionRestoreAbort.current?.abort();
      sessionRestoreAbort.current = null;
      matrixAuthAbort.current?.abort();
      matrixAuthAbort.current = null;
      finishRestore("Sign-in restoration timed out. You are not connected; your saved sign-in is still available. Try connecting again.");
    }, 30_000);
    return () => {
      if (sessionRestoreTimeout.current !== null) window.clearTimeout(sessionRestoreTimeout.current);
      sessionRestoreTimeout.current = null;
    };
  }, [evmBridge, finishRestore, lifecycle]);

  function openConnect() {
    setConnectOpen(true);
  }

  function openAccountSwitch() {
    const current = sessionRef.current;
    if (current?.kind === "evm") {
      void openAppKit({ view: "Account", namespace: "eip155" }).catch((cause: unknown) => {
        notify(t("errors.connectWalletMenu"));
      });
    } else if (current?.kind === "polkadot") {
      setPolkadotSwitchOpen(true);
    }
  }

  async function switchPolkadotAccount(address: string) {
    const previous = sessionRef.current;
    if (previous?.kind !== "polkadot") throw new Error("The Polkadot session changed. Reopen Account to switch accounts.");
    setSwitchingAccount(true);
    try {
      await switchPolkadotSession(
        previous,
        address,
        () => sessionRef.current,
        (selectedAddress) => connectBrowserSession("polkadot", selectedAddress),
        setSession,
      );
    } finally {
      setSwitchingAccount(false);
    }
  }

  useEffect(() => {
    if (oauthCallbackAttempted.current || !hasMatrixAuthCallback()) return;
    oauthCallbackAttempted.current = true;
    let cancelled = false;
    let authenticationSucceeded = false;
    const abortController = new AbortController();
    matrixAuthAbort.current = abortController;
    void completeMatrixAuthCallback().then(async (stored) => {
      if (!stored) return;
      if (cancelled || abortController.signal.aborted) {
        void revokeMatrixOAuthSession(stored, false).catch(() => undefined);
        return;
      }
      authenticationSucceeded = true;
      provisionalMatrixAuth.current = stored;
      const connected = await connectMatrixTokenSession(stored, { locus: null, signal: abortController.signal });
      if (cancelled || abortController.signal.aborted) { connected.session.cleanup?.(); return; }
      provisionalMatrixAuth.current = null;
      if (connected.state === "CONNECTED") setSession(connected.session);
      else {
        setPendingMatrixConnection(connected);
        setConnectOpen(true);
        if (!(["AUTHENTICATED", "DEVICE_KEYS_READY", "TRUST_CHECKING", "TRUST_UNKNOWN"] as MatrixConnectionState[]).includes(connected.state)) {
          finishRestore(matrixRestoreMessage(connected));
        }
      }
    }).catch(() => {
      if (abortController.signal.aborted) return;
      finishRestore(authenticationSucceeded
        ? t("auth.matrixCryptoInitializationFailed")
        : t("auth.matrixSignInFailed"));
    });
    return () => {
      cancelled = true;
      abortController.abort();
      if (matrixAuthAbort.current === abortController) matrixAuthAbort.current = null;
    };
  }, [finishRestore, setSession, t]);

  useEffect(() => {
    if (lifecycle !== "restoring" || sessionRestoreAttempted.current || oauthCallbackAttempted.current) return;
    let saved: { kind?: "evm" | "polkadot" | "solana"; address?: string; connectionId?: string } | null = null;
    const preferredKind = activeSessionKind(window.localStorage);
    try {
      if (preferredKind !== "matrix") {
        const stored = window.localStorage.getItem("locus.session.v1");
        if (stored) saved = JSON.parse(stored) as { kind?: "evm" | "polkadot" | "solana"; address?: string; connectionId?: string };
      }
    } catch {
      finishRestore("The saved wallet session could not be read. It has been kept so you can retry.");
      return;
    }
    // Restore the last selected Ownership first. A dormant Matrix login may
    // remain saved for later use, but must never override an EVM session that
    // the user explicitly connected after it.
    if (saved?.kind && saved.address) {
      sessionRestoreAttempted.current = true;
      const restoreId = ++sessionRestoreEpoch.current;
      if (saved.kind === "evm") {
        evmBridge.beginRestore(saved.address);
        return;
      }
      const restore = restoreBrowserSession(saved.kind, saved.connectionId ?? saved.address);
      void restore.then((restored) => {
        if (restoreId !== sessionRestoreEpoch.current) { restored.cleanup?.(); return; }
        if (restored.address.toLowerCase() !== saved!.address!.toLowerCase()) throw new Error("The restored wallet account changed.");
        setSession(restored);
      }).catch((cause) => {
        if (restoreId !== sessionRestoreEpoch.current) return;
        finishRestore("Could not restore the wallet session. You remain disconnected. Try connecting again.");
      });
      return;
    }
    if (preferredKind && preferredKind !== "matrix") {
      sessionRestoreAttempted.current = true;
      finishRestore("The saved wallet session is no longer available. Choose a connection method to sign in again.");
      return;
    }
    const matrixStored = readStoredMatrixSession();
    if (matrixStored) {
      sessionRestoreAttempted.current = true;
      const restoreId = ++sessionRestoreEpoch.current;
      const abortController = new AbortController();
      sessionRestoreAbort.current = abortController;
      void restoreMatrixSession(matrixStored, { locus: null, signal: abortController.signal }).then((connected) => {
        if (abortController.signal.aborted || restoreId !== sessionRestoreEpoch.current) { connected.session.cleanup?.(); return; }
        if (connected.state === "CONNECTED") setSession(connected.session);
        else {
          setPendingMatrixConnection(connected);
          if (matrixStateRequiresUserInteraction(connected.state, "restore")) setConnectOpen(true);
        }
      }).catch((cause) => {
        if (abortController.signal.aborted || restoreId !== sessionRestoreEpoch.current) return;
        finishRestore("Could not restore the Matrix session. You remain disconnected. Try signing in again.");
      }).finally(() => {
        if (sessionRestoreAbort.current === abortController) sessionRestoreAbort.current = null;
      });
      return;
    }
    if (window.localStorage.getItem("locus.matrix.session.v1") || window.sessionStorage.getItem("locus.matrix.session.v1")) {
      sessionRestoreAttempted.current = true;
      finishRestore("The saved Matrix sign-in is incomplete and could not be read. No session is connected; sign out to clear it or try signing in again.");
      return;
    }
    sessionRestoreAttempted.current = true;
    finishRestore();
  }, [evmBridge, finishRestore, lifecycle, network.locus, network.status, networkMode, setSession, session]);

  useEffect(() => {
    const pending = pendingMatrixConnection;
    if (!pending || session) return;
    const settleRestore = () => {
      if (pending.state === "CONNECTED") {
        setSession(pending.session);
        setPendingMatrixConnection(null);
        setConnectOpen(false);
        finishRestore();
        return;
      }
      if (["AUTHENTICATED", "DEVICE_KEYS_READY", "TRUST_CHECKING", "TRUST_UNKNOWN"].includes(pending.state)) return;
      if (pending.state === "RELOGIN_REQUIRED") finishRestore(matrixRestoreMessage(pending));
      else if (pending.state.startsWith("VERIFICATION_")) finishRestore(matrixRestoreMessage(pending));
    };
    const unsubscribe = pending.subscribe(settleRestore);
    settleRestore();
    return unsubscribe;
  }, [finishRestore, pendingMatrixConnection, session, setSession]);

  useEffect(() => {
    if (session?.kind !== "matrix" || !session.access) return;
    const descriptor = network.deployment;
    if (network.status !== "ready" || !network.locus || !descriptor || serviceId === null) {
      session.access.setScope(null);
      return;
    }
    const networkDomain = descriptor.genesisHash;
    session.access.setScope({
      key: `${network.networkId}:${networkDomain.toLowerCase()}:${serviceId}`,
      networkId: network.networkId,
      networkDomain,
      serviceId,
      locus: network.locus,
    });
  }, [network.deployment, network.locus, network.networkId, network.status, serviceId, session]);

  useEffect(() => {
    if (!networkMode || network.status !== "ready" || !locus || !sessionOwner) return;
    const subject = locus.session?.subject ?? sessionOwner;
    let active = true;
    const abort = new AbortController();
    const scope = currentOperationScope(locus, network.networkId, subject);
    const watching = new Set<string>();
    const records = pendingOperationsForScope(window.localStorage, scope)
      .filter((operation) => !["finalized", "failed", "not-submitted"].includes(operation.phase));

    const watch = async (operation: (typeof records)[number]) => {
      if (!active || watching.has(operation.operationId)) return;
      if (!operation.transactionId || !operation.actionHash) {
        publishTransactionNotice({
          id: `operation-${operation.operationId}`,
          title: t("common.transaction"),
          message: t("lifecycle.submissionUnknown"),
          tone: "error",
          dismissible: true,
        });
        return;
      }
      watching.add(operation.operationId);
      const noticeId = `operation-${operation.operationId}`;
      publishTransactionNotice({
        id: noticeId,
        title: t("common.transaction"),
        message: t("lifecycle.checkingSaved"),
        transactionId: operation.transactionId,
        busy: true,
      });
      try {
        const result = await locus.waitForFinalized(operation.transactionId, {
          actionHash: operation.actionHash,
          intervalMs: 1_000,
          timeoutMs: 180_000,
          signal: abort.signal,
          onUpdate: (update) => {
            if (!active) return;
            applyLifecycleUpdate(window.localStorage, operation.operationId, update);
            const message = update.status.status === "reorged" ? t("lifecycle.reorged")
              : update.status.status === "submission_unknown" ? t("lifecycle.submissionUnknown")
                : update.confirmation === "best" ? t("lifecycle.bestIncluded")
                  : update.confirmation === "finalized"
                    ? update.actionResult === "applied" ? t("lifecycle.finalizedApplied")
                      : update.actionResult ? t("lifecycle.finalizedFailure") : t("lifecycle.finalizedReceiptPending")
                    : t("lifecycle.accepted");
            publishTransactionNotice({
              id: noticeId,
              title: t("common.transaction"),
              message,
              transactionId: update.transactionId,
              busy: (update.confirmation !== "finalized" || !update.actionResult) && update.status.status !== "submission_unknown",
              ...(update.confirmation === "finalized" && update.actionResult && update.actionResult !== "applied" ? { tone: "error" as const } : {}),
              dismissible: true,
            });
          },
        });
        if (!active) return;
        updatePendingOperation(window.localStorage, operation.operationId, {
          transactionId: result.transactionId,
          actionHash: result.actionHash,
          packageHash: result.packageHash,
          phase: result.actionReceipt.status === "applied" ? "finalized" : "failed",
          confirmation: "finalized",
          actionResult: result.actionReceipt.status,
          lastKnownStatus: result.transactionStatus,
        });
        publishTransactionNotice({
          id: noticeId,
          title: t("common.transaction"),
          message: result.actionReceipt.status === "applied" ? t("lifecycle.finalizedApplied") : t("lifecycle.finalizedFailure"),
          transactionId: result.transactionId,
          ...(result.actionReceipt.status === "applied" ? {} : { tone: "error" as const }),
          dismissible: true,
        });
      } catch (error) {
        if (!active || abort.signal.aborted) return;
        const code = error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code) : "";
        const definiteFailure = code === "WORK_FAILED";
        if (definiteFailure) {
          const lastStatus = error && typeof error === "object" ? (error as { lastStatus?: { status?: string } }).lastStatus : undefined;
          updatePendingOperation(window.localStorage, operation.operationId, {
            phase: "failed",
            confirmation: "unknown",
            lastKnownStatus: lastStatus?.status ?? "failed",
            ...(error instanceof Error ? { lastError: error.message } : {}),
          });
        }
        publishTransactionNotice({
          id: noticeId,
          title: t("common.transaction"),
          message: definiteFailure ? t("lifecycle.finalizedFailure") : code === "SUBMISSION_UNKNOWN" ? t("lifecycle.submissionUnknown") : t("lifecycle.timeout"),
          transactionId: operation.transactionId,
          ...(definiteFailure ? { tone: "error" as const } : {}),
          actionLabel: t("common.retry"),
          onAction: () => { void watch(operation); },
          dismissible: true,
        });
      } finally {
        watching.delete(operation.operationId);
      }
    };

    for (const operation of records) void watch(operation);
    return () => {
      active = false;
      abort.abort("account or network scope changed");
    };
  }, [locus, network.networkId, network.status, networkMode, publishTransactionNotice, sessionOwner, t]);

  useEffect(() => {
    const id = matrixAuthorizationNoticeId;
    const previousId = currentAuthorizationNoticeId.current;
    if (previousId !== id) {
      if (previousId) clearTransactionNotice(previousId);
      currentAuthorizationNoticeId.current = id;
      lastAuthorizationNoticeState.current = "";
    }
    if (!id || session?.kind !== "matrix" || !access) return;
    if (!currentAuthorizationScopeKey || access.scopeKey !== currentAuthorizationScopeKey) {
      clearTransactionNotice(id);
      return;
    }
    const stateKey = `${access.identity}:${access.authorization}:${access.error ?? ""}`;
    const changed = stateKey !== lastAuthorizationNoticeState.current;
    lastAuthorizationNoticeState.current = stateKey;
    if (access.identity === "STATUS_UNKNOWN") {
      // During first connection this is an expected loading state. Only surface
      // a notice after a trust read has produced an actual recoverable error.
      if (!access.error) {
        clearTransactionNotice(id);
        return;
      }
      if (changed && !dismissedAuthorizationNotices.current.has(id)) {
        publishTransactionNotice({
          id,
          title: t("notices.deviceStatusUnavailable"),
          message: t("auth.deviceUnknown"),
          actionLabel: t("auth.checkStatus"),
          onAction: () => { void retryAuthorization(); },
          dismissible: true,
        });
      }
      return;
    }
    if (access.identity !== "CONNECTED") {
      dismissedAuthorizationNotices.current.delete(id);
      clearTransactionNotice(id);
      return;
    }
    const status = access.authorization;
    if (status === "READY") {
      dismissedAuthorizationNotices.current.delete(id);
      clearTransactionNotice(id);
      return;
    }
    if (["RETRY_REQUIRED", "REJECTED", "REVOKED"].includes(status)) {
      if (!changed) return;
      dismissedAuthorizationNotices.current.delete(id);
      const message = status === "RETRY_REQUIRED" ? t("auth.authorizationNeedsAction")
        : status === "REVOKED" ? t("auth.authorizationRevoked") : t("auth.authorizationRejected");
      publishTransactionNotice({
        id,
        title: t("auth.authorizationNeedsAction"),
        message,
        tone: "error",
        actionLabel: status === "RETRY_REQUIRED" || status === "REJECTED" ? t("auth.retry") : undefined,
        onAction: status === "RETRY_REQUIRED" || status === "REJECTED" ? () => { void retryAuthorization(); } : undefined,
        dismissible: true,
      });
      return;
    }
    if (status === "STATUS_UNKNOWN") {
      if (changed && !dismissedAuthorizationNotices.current.has(id)) {
        publishTransactionNotice({
          id,
          title: t("auth.authorizationNeedsAction"),
          message: t("auth.authorizationUnknown"),
          actionLabel: t("auth.checkStatus"),
          onAction: () => { void retryAuthorization(); },
          dismissible: true,
        });
      }
      return;
    }
    // Authorization is tracked in session state. Keep normal preparing/queued/confirming
    // transitions quiet; only a state that needs user attention creates a notice.
    dismissedAuthorizationNotices.current.delete(id);
    clearTransactionNotice(id);
  }, [access?.authorization, access?.error, access?.identity, access?.scopeKey, clearTransactionNotice, currentAuthorizationScopeKey, matrixAuthorizationNoticeId, publishTransactionNotice, retryAuthorization, session?.kind, t]);

  useEffect(() => {
    if (!session) return;
    if (session.kind === "matrix") {
      return session.matrix?.subscribeSecurity?.((message) => {
        notify(t("auth.securitySessionEnded"));
        clearSession();
      });
    }
    if (session.kind === "evm") return () => undefined;
    return watchBrowserSession(session, (address) => {
      if (!address || address.toLowerCase() !== session.address.toLowerCase()) {
        clearSession();
      }
    });
  }, [clearSession, session]);

  useEffect(() => {
    if (session?.kind === "pqc" && session.pqcScope !== network.pqcScope) clearSession();
  }, [clearSession, network.pqcScope, session]);

  function disconnectSession() {
    if (session?.kind === "pqc") {
      clearSession();
      return;
    }
    markSessionDisconnected(window.localStorage);
    evmBridge.explicitDisconnect();
    setEvmConnectError("");
    provisionalMatrixAuth.current = null;
    try { session?.cleanup?.(); } catch { /* Local sign-out must complete even if a wallet cleanup fails. */ }
    if (pendingMatrixConnection && pendingMatrixConnection.session !== session) {
      try { pendingMatrixConnection.session.cleanup?.(); } catch { /* Continue clearing the provisional Matrix sign-in. */ }
    }
    setPendingMatrixConnection(null);
    finishRestore();
  }

  function signOutMatrix(storedOverride?: MatrixOAuthSession | null) {
    const stored = storedOverride ?? pendingMatrixConnection?.stored ?? readStoredMatrixSession() ?? provisionalMatrixAuth.current;
    provisionalMatrixAuth.current = null;
    matrixAuthAbort.current?.abort();
    matrixAuthAbort.current = null;
    try { session?.cleanup?.(); } catch { /* Continue local Matrix sign-out. */ }
    if (pendingMatrixConnection && pendingMatrixConnection.session !== session) {
      try { pendingMatrixConnection.session.cleanup?.(); } catch { /* Continue local Matrix sign-out. */ }
    }
    setPendingMatrixConnection(null);
    clearSession();
    finishRestore();
    void signOutMatrixSession(stored).catch(() => notify(t("auth.signOutCleanup")));
  }

  function cancelMatrixSignIn(connection: MatrixConnected | null) {
    const authenticated = connection ?? pendingMatrixConnection;
    const stored = authenticated?.stored ?? provisionalMatrixAuth.current ?? readStoredMatrixSession();
    if (authenticated && authenticated.session !== session) {
      try { authenticated.session.cleanup?.(); } catch { /* Retire the dialog's crypto client before changing its stored device state. */ }
    }
    if (authenticated && !authenticated.freshDevice) {
      disconnectSession();
      setConnectOpen(false);
      return;
    }
    if (authenticated || provisionalMatrixAuth.current) signOutMatrix(stored);
    else disconnectSession();
    setConnectOpen(false);
  }

  useEffect(() => {
    setSelectedAssetId(null);
    setAmount("");
    setAmountTouched(false);
    setRecipientTouched(false);
    setSendAttempted(false);
    setSendFormError("");
    setSendState({ status: "idle" });
  }, [network.networkId]);

  useEffect(() => {
    setAmount("");
    setAmountTouched(false);
    setRecipient("");
    setRecipientType("matrix");
    setMatrixRecipientState({ status: "idle" });
    setRecipientTouched(false);
    setSendAttempted(false);
    setSendFormError("");
    setSendState({ status: "idle" });
    setSelectedAssetId(null);
    setAssetSearch("");
    setAssetPickerOpen(false);
    setTypeOpen(false);
    setReviewOpen(false);
    setReceiveAsset(null);
    setCreateAssetOpen(false);
    setDetailAsset(null);
    setPolkadotSwitchOpen(false);
    setTransactionNotices((current) => current.filter((notice) => !notice.ephemeral));
  }, [session?.connectionId, session?.kind, session?.address]);

  useEffect(() => {
    if (!networkMode || !session) {
      setSessionActivity([]);
      return;
    }
    const key = sessionActivityKey(network.networkId, formatLocusId(session.owner));
    try {
      const stored = window.localStorage.getItem(key);
      setSessionActivity(stored ? JSON.parse(stored) as ActivityItem[] : []);
    } catch {
      setSessionActivity([]);
    }
  }, [network.networkId, networkMode, session]);

  const currentDemoAsset = demoAssets[demoAssetIndex];
  const currentNetworkAsset = assets.find((asset) => asset.assetIdHex === selectedAssetId) ?? assets[0] ?? null;
  const currentAsset = networkMode ? currentNetworkAsset : currentDemoAsset;
  const filteredAssets = useMemo(
    () => networkMode
      ? assets.filter((asset) => {
        const matchesClass = assetFilter === "all"
          || (assetFilter === "crypto" && asset.presentation.class === "crypto")
          || (assetFilter === "equities" && asset.presentation.class === "equity-demo")
          || (assetFilter === "custom" && asset.presentation.class === "custom");
        return matchesClass && (!search || `${asset.name} ${asset.symbol} ${asset.presentation.class} ${asset.assetIdHex}`.toLowerCase().includes(search.toLowerCase()));
      })
      : demoAssets.filter((asset) => !search || `${asset.name} ${asset.symbol}`.toLowerCase().includes(search.toLowerCase())),
    [assetFilter, assets, networkMode, search],
  );
  const currentResolution = useMemo(() => resolveRecipient(recipientType, recipient), [recipient, recipientType]);
  const resolvedRecipient = useMemo(() => {
    if (recipientType !== "matrix") return currentResolution;
    const userId = recipient.trim();
    const resolverUrl = network.network?.matrixResolverUrl;
    const scope = `${network.networkId}:${resolverUrl ?? ""}`;
    const state = "userId" in matrixRecipientState && matrixRecipientState.userId === userId && matrixRecipientState.scope === scope
      ? matrixRecipientState
      : { status: "idle" as const };
    if (state.status === "resolved") {
      return { ...currentResolution, ownership: state.ownership, valid: true, configured: true, detectedType: "matrix" as const, message: "Matrix Ownership verified." };
    }
    if (state.status === "resolving") return { ...currentResolution, valid: false, configured: true, message: "Resolving Matrix Ownership…" };
    if (state.status === "key-changed" || state.status === "unavailable" || state.status === "error") {
      return { ...currentResolution, valid: false, configured: true, message: state.message };
    }
    if (resolverUrl && isCompleteMatrixUserId(userId)) {
      return { ...currentResolution, valid: false, configured: true, message: "Waiting to resolve Matrix Ownership…" };
    }
    return currentResolution;
  }, [currentResolution, matrixRecipientState, network.network?.matrixResolverUrl, network.networkId, recipient, recipientType]);
  const recipientTextError = validateRecipientText(recipient, recipientType);
  const matrixResolutionPending = resolvedRecipient.message.startsWith("Resolving") || resolvedRecipient.message.startsWith("Waiting to resolve");
  const asyncRecipientError = recipientType === "matrix" && recipient.trim() && !resolvedRecipient.valid && !matrixResolutionPending && resolvedRecipient.configured
    ? resolvedRecipient.message
    : null;
  const recipientFieldError = recipientTouched || sendAttempted
    ? recipientTextError ?? asyncRecipientError ?? (!resolvedRecipient.valid && recipient.trim() && !matrixResolutionPending ? resolvedRecipient.message : null)
    : null;
  const amountFieldError = amountTouched || sendAttempted
    ? currentAsset ? validatePositiveAmount(amount, currentAsset.decimals, currentAsset.balance) : amount.trim() ? "Choose an asset first." : null
    : null;

  useEffect(() => {
    const userId = recipient.trim();
    if (!networkMode || recipientType !== "matrix" || !isCompleteMatrixUserId(userId)) {
      setMatrixRecipientState({ status: "idle" });
      return;
    }
    const resolverUrl = network.network?.matrixResolverUrl;
    const scope = `${network.networkId}:${resolverUrl ?? ""}`;
    if (!resolverUrl) {
      setMatrixRecipientState({ status: "unavailable", userId, scope, message: "Matrix recipient resolver is not configured for this network." });
      return;
    }
    let active = true;
    const controller = new AbortController();
    setMatrixRecipientState({ status: "idle" });
    const timer = window.setTimeout(() => {
      if (!active) return;
      setMatrixRecipientState({ status: "resolving", userId, scope });
      resolveMatrixRecipient(userId, { resolverUrl, signal: controller.signal }).then((ownership) => {
        if (active) setMatrixRecipientState({ status: "resolved", userId, scope, ownership });
      }).catch((error: unknown) => {
        if (!active || controller.signal.aborted) return;
        const code = error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code) : "";
        const message = code === "MATRIX_MASTER_KEY_CHANGED" ? t("send.matrixKeyChanged")
          : code === "CROSS_SIGNING_UNAVAILABLE" || code === "MATRIX_RESOLVER_UNCONFIGURED" ? t("send.resolverUnavailable")
            : t("send.resolveFailed");
        setMatrixRecipientState({
          status: code === "MATRIX_MASTER_KEY_CHANGED" ? "key-changed"
            : code === "CROSS_SIGNING_UNAVAILABLE" || code === "MATRIX_RESOLVER_UNCONFIGURED" ? "unavailable"
              : "error",
          userId,
          scope,
          message,
        });
      });
    }, MATRIX_RECIPIENT_DEBOUNCE_MS);
    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [networkMode, network.network?.matrixResolverUrl, network.networkId, recipient, recipientType, t]);
  const activity = networkMode ? sessionActivity : [];
  const filteredActivity = activity.filter((entry) => includeActivityItem(entry.kind === "swap" ? "swap" : entry.direction, filter, BROWSER_LOCAL_ACTIVITY_CAPABILITIES));

  function notify(message: string) {
    const id = `ephemeral-feedback:${++ephemeralNoticeSequence.current}`;
    setTransactionNotices((current) => [
      ...current.filter((notice) => !notice.ephemeral),
      { id, title: "", message, ephemeral: true, autoDismissMs: 2_600 },
    ]);
  }

  function chooseType(type: RecipientType) {
    setRecipientType(type);
    setTypeOpen(false);
  }

  function changeRecipient(value: string) {
    setRecipient(value);
    const detected = detectRecipientType(value);
    if (detected) setRecipientType(detected);
  }

  function chooseNetworkAsset(asset: AssetView) {
    if (["awaiting-signature", "submitting", "submitted"].includes(sendState.status)) {
      navigateToPage("send");
      return;
    }
    setSelectedAssetId(asset.assetIdHex);
    setAmount("");
    setAmountTouched(false);
    setSendAttempted(false);
    setSendFormError("");
    setSendState({ status: "idle" });
    navigateToPage("send");
  }

  function updateRecipient(value: string) {
    if (["awaiting-signature", "submitting", "submitted"].includes(sendState.status)) return;
    changeRecipient(value);
    setSendState({ status: "idle" });
    setSendFormError("");
  }

  function updateAmount(value: string) {
    if (["awaiting-signature", "submitting", "submitted"].includes(sendState.status)) return;
    setAmount(value);
    setSendState({ status: "idle" });
    setSendFormError("");
  }

  function continueSend() {
    setSendAttempted(true);
    setSendFormError("");
    const assetForSend = networkMode ? currentNetworkAsset : currentDemoAsset;
    if (!assetForSend) { setSendFormError("No asset is available on this network."); return; }
    if (!recipient.trim() || !amount.trim() || recipientTextError || validatePositiveAmount(amount, assetForSend.decimals, assetForSend.balance)) return;
    if (!networkMode) { notify(t("send.demoNotice", { amount, symbol: currentDemoAsset.symbol, recipient })); return; }
    if (!("assetId" in assetForSend)) { setSendFormError("No network asset is selected."); return; }
    if (network.status !== "ready" || !locus) { setSendFormError("The selected network is unavailable. Retry the connection before sending."); return; }
    if (!session) { openConnect(); return; }
    if (!canPerformAuthorizedAction()) { setSendFormError(authorizationWaitMessage()); return; }
    if (!resolvedRecipient.valid || !resolvedRecipient.ownership) return;
    try {
      const subject = locus.session?.subject ?? session.owner;
      const pending = unresolvedOperationsForScope(window.localStorage, currentOperationScope(locus, network.networkId, subject))
        .filter((operation) => operation.operationType === "transfer");
      if (pending.length > 0) {
        setSendFormError(t("lifecycle.timeout"));
        return;
      }
    } catch {
      setSendFormError(t("lifecycle.unsupported"));
      return;
    }
    let parsedAmount: bigint;
    try { parsedAmount = parseUnits(amount, assetForSend.decimals); } catch { return; }
    if (assetForSend.balance === null || parsedAmount > assetForSend.balance) return;
    setReviewOpen(true);
  }

  async function confirmSend() {
    if (!canPerformAuthorizedAction()) {
      setReviewOpen(false);
      setSendFormError(authorizationWaitMessage());
      return;
    }
    const assetForSend = currentNetworkAsset;
    if (!assetForSend || !locus || !session || !resolvedRecipient.ownership) return;
    const destinationOwner = resolvedRecipient.ownership;
    let parsedAmount: bigint;
    try { parsedAmount = parseUnits(amount, assetForSend.decimals); } catch { return; }
    const submittedNetwork = network.networkId;
    const expectedScope: LiquidityScope = {
      networkId: submittedNetwork,
      serviceId,
      connectionId: session.connectionId ?? null,
      ownerKey: toHex(ownershipKey(session.owner)).toLowerCase(),
    };
    setReviewOpen(false);
    let submittedTransactionId = "";
    const subject = locus.session?.subject ?? session.owner;
    const tracking = createPendingOperationTracker(locus, submittedNetwork, subject, "transfer");
    const transactionNoticeId = `operation-${tracking.operation.operationId}`;
    try {
      setSendState({ status: "awaiting-signature" });
      publishTransactionNotice({
        id: transactionNoticeId,
        title: t("send.transferPending"),
        message: t("lifecycle.requestSignature"),
        busy: true,
      });
      const applied = await transferAndWait(locus, assetForSend.assetId, destinationOwner, parsedAmount, submittedNetwork, (submitted) => {
        submittedTransactionId = submitted.transactionId;
        publishTransactionNotice({
          id: transactionNoticeId,
          title: t("send.transferPending"),
          message: t("lifecycle.accepted"),
          transactionId: submitted.transactionId,
          busy: true,
        });
        if (isLiquidityScopeCurrent(expectedScope)) setSendState({ status: "submitted", transactionId: submitted.transactionId, actionHash: submitted.actionHash, networkId: submittedNetwork });
      }, () => {
        publishTransactionNotice({
          id: transactionNoticeId,
          title: t("send.transferPending"),
          message: t("lifecycle.bestIncluded"),
          transactionId: submittedTransactionId,
          busy: true,
        });
        if (isLiquidityScopeCurrent(expectedScope)) setSendState({ status: "best-included", transactionId: submittedTransactionId, networkId: submittedNetwork });
        void refreshAssets();
      }, tracking, (update) => {
        const message = update.status.status === "reorged" ? t("lifecycle.reorged")
          : update.status.status === "submission_unknown" ? t("lifecycle.submissionUnknown")
            : update.confirmation === "best" ? t("lifecycle.bestIncluded")
              : update.confirmation === "finalized"
                ? update.actionResult === "applied" ? t("lifecycle.finalizedApplied")
                  : update.actionResult ? t("lifecycle.finalizedFailure") : t("lifecycle.finalizedReceiptPending")
                : t("lifecycle.accepted");
        publishTransactionNotice({
          id: transactionNoticeId,
          title: t("send.transferPending"),
          message,
          transactionId: update.transactionId,
          busy: update.confirmation !== "finalized" || !update.actionResult,
          ...(update.confirmation === "finalized" && update.actionResult && update.actionResult !== "applied" ? { tone: "error" as const } : {}),
        });
      });
      publishTransactionNotice({ id: transactionNoticeId, title: t("send.transferComplete"), message: t("lifecycle.finalizedApplied"), transactionId: applied.transactionId, dismissible: true });
      if (!isLiquidityScopeCurrent(expectedScope)) return;
      setSendState((current) => current.status === "best-included" && current.transactionId === applied.transactionId ? applied : current);
      const nextActivity = [{ direction: "sent" as const, asset: assetForSend.symbol, recipient, amount: formatUnits(parsedAmount, assetForSend.decimals), transactionId: applied.transactionId }, ...sessionActivity];
      setSessionActivity(nextActivity);
      try { window.localStorage.setItem(sessionActivityKey(submittedNetwork, formatLocusId(session.owner)), JSON.stringify(nextActivity)); } catch { /* A local activity write cannot change transaction finality. */ }
      void refreshAssets();
      notify("Sent");
    } catch (error) {
      const errorCode = error && typeof error === "object" && "code" in error ? (error as { code?: unknown }).code : undefined;
      const reorged = errorCode === -32042 || (error instanceof Error && (error.message.includes("removed from the best chain") || error.message.includes("TRANSACTION_REORGED")));
      const savedOperation = pendingOperationsForScope(window.localStorage, currentOperationScope(locus, submittedNetwork, subject))
        .find((operation) => operation.operationId === tracking.operation.operationId);
      if (submittedTransactionId || savedOperation?.phase === "submission-unknown" || savedOperation?.phase === "submitted" || savedOperation?.phase === "best-included" || savedOperation?.phase === "reorged") {
        const unresolved = savedOperation?.phase !== "failed" && savedOperation?.phase !== "finalized";
        const visibleError = unresolved
          ? (savedOperation?.phase === "reorged" || reorged ? t("lifecycle.reorged") : t("lifecycle.timeout"))
          : text(knownActionErrorMessage(error) ?? t("lifecycle.finalizedFailure"));
        publishTransactionNotice({
          id: transactionNoticeId,
          title: unresolved ? t("send.transferPending") : t("send.transferFailed"),
          message: visibleError,
          ...(submittedTransactionId ? { transactionId: submittedTransactionId } : {}),
          ...(unresolved ? {} : { tone: "error" as const }),
          busy: unresolved,
          dismissible: true,
        });
      } else {
        const details = error instanceof Error ? error.message : String(error);
        updatePendingOperation(window.localStorage, tracking.operation.operationId, { phase: "not-submitted", lastError: details });
        publishTransactionNotice({ id: transactionNoticeId, title: t("send.transferFailed"), message: text(knownActionErrorMessage(error) ?? details), tone: "error", dismissible: true });
      }
      if (isLiquidityScopeCurrent(expectedScope)) {
        setSendState((current) => {
          const ownsCurrentSubmission = submittedTransactionId
            ? "transactionId" in current && current.transactionId === submittedTransactionId
            : current.status === "awaiting-signature" || current.status === "submitting";
          return ownsCurrentSubmission
            ? savedOperation?.phase === "failed" || savedOperation?.phase === "finalized"
              ? { status: "failed", error: reorged ? t("lifecycle.reorged") : text(knownActionErrorMessage(error) ?? t("lifecycle.finalizedFailure")), networkId: submittedNetwork, ...(submittedTransactionId ? { transactionId: submittedTransactionId } : {}) }
              : submittedTransactionId || savedOperation?.phase === "submission-unknown" || savedOperation?.phase === "submitted" || savedOperation?.phase === "best-included" || savedOperation?.phase === "reorged"
              ? { status: "submitted", transactionId: submittedTransactionId || savedOperation?.transactionId || "", actionHash: savedOperation?.actionHash, networkId: submittedNetwork }
              : { status: "failed", error: reorged ? t("lifecycle.reorged") : text(knownActionErrorMessage(error) ?? "Transaction failed."), networkId: submittedNetwork }
            : current;
        });
      }
    }
  }

  function recordSwap(item: { assetIn: string; assetOut: string; amountIn: string; amountOut: string; transactionId: string; networkId: string }) {
    if (!session || networkIdRef.current !== item.networkId) return;
    const nextActivity: ActivityItem[] = [{
      kind: "swap",
      assetIn: item.assetIn,
      assetOut: item.assetOut,
      amountIn: item.amountIn,
      amountOut: item.amountOut,
      transactionId: item.transactionId,
    }, ...sessionActivity];
    setSessionActivity(nextActivity);
    try { window.localStorage.setItem(sessionActivityKey(item.networkId, formatLocusId(session.owner)), JSON.stringify(nextActivity)); } catch { /* A local activity write cannot change transaction finality. */ }
    void refreshAssets();
  }

  return (
    <GlobalNotificationProvider onNotify={notify}>
    <div className="app-shell" data-locus-mode={network.mode}>
      <aside className="sidebar">
        <a className="brand" href={pathForRoute("assets", import.meta.env.BASE_URL)} aria-label={t("common.home")} onClick={(event) => { event.preventDefault(); navigateToPage("assets"); }}>Locus</a>
        <nav aria-label={t("common.primaryNavigation")}>
          {visibleRoutes.map((entry) => (
            <button type="button" className={page === entry || (entry === "liquidity" && page === "liquidity-new") ? "nav-item active" : "nav-item"} key={entry} aria-current={page === entry || (entry === "liquidity" && page === "liquidity-new") ? "page" : undefined} onClick={() => navigateToPage(entry)}>
              <span className="nav-icon" aria-hidden="true">{entry === "send" ? <Send size={17} /> : entry === "assets" ? <Coins size={17} /> : entry === "swap" ? <ArrowLeftRight size={17} /> : entry === "liquidity" ? <Droplets size={17} /> : <History size={17} />}</span><span className="nav-label">{t(`common.${entry === "liquidity-new" ? "liquidity" : entry}` as "common.assets" | "common.send" | "common.swap" | "common.liquidity" | "common.activity")}</span>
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

      <MobileNavigation route={page} homeHref={pathForRoute("assets", import.meta.env.BASE_URL)} onHome={() => navigateToPage("assets")} onNavigate={navigateToPage}>
            <AccountMenu pqcLocus={network.pqcScope ? locus : null} pqcControllerEnabled={canPerformAuthorizedAction()} session={session} lifecycle={lifecycle} restoreError={restoreError} pendingKind={walletConnectPending} onConnect={openConnect} onSwitchAccount={openAccountSwitch} switchingAccount={switchingAccount} onDisconnect={disconnectSession} onRemoveMatrixDevice={() => signOutMatrix()} authorizationState={accountAuthorizationState} identityState={access?.identity} authorizationError={accountAuthorizationError} onRetryAuthorization={() => void retryAuthorization()} />
      </MobileNavigation>

      <main className="main">
        <header className="topbar">
          <AccountMenu pqcLocus={network.pqcScope ? locus : null} pqcControllerEnabled={canPerformAuthorizedAction()} session={session} lifecycle={lifecycle} restoreError={restoreError} pendingKind={walletConnectPending} onConnect={openConnect} onSwitchAccount={openAccountSwitch} switchingAccount={switchingAccount} onDisconnect={disconnectSession} onRemoveMatrixDevice={() => signOutMatrix()} authorizationState={accountAuthorizationState} identityState={access?.identity} authorizationError={accountAuthorizationError} onRetryAuthorization={() => void retryAuthorization()} />
        </header>

        {networkMode && network.status !== "ready" && (
          <section className="connection-card card">
            <div><strong>{network.error?.category === "DEPLOYMENT_UNAVAILABLE"
              ? t("errors.networkNotConfigured", { network: network.networkId === "local" ? t("common.local") : t("common.testnet") })
              : t("errors.unableNetwork", { network: network.networkId === "local" ? t("common.local") : t("common.testnet") })}</strong>
              <p>{network.error?.category === "CONFIG_ERROR" ? t("errors.configError")
                : network.error?.category === "DEPLOYMENT_MISMATCH" ? t("errors.deploymentMismatch")
                  : network.error?.category === "DEPLOYMENT_UNAVAILABLE" ? t("errors.deploymentUnavailable")
                    : t("errors.backendUnavailable")}</p></div>
            {network.status === "error" && <ActionButton variant="secondary" icon={RefreshCw} onClick={network.reconnect}>{t("common.retry")}</ActionButton>}
          </section>
        )}

        {page === "send" && <SendPage networkMode={networkMode} status={network.status} hasSession={Boolean(sessionOwner)} balanceState={currentNetworkAsset ? getAssetBalanceState(currentNetworkAsset) : sessionOwner ? "loading" : "signed-out"} asset={currentAsset} assets={assets} assetSearch={assetSearch} assetPickerOpen={assetPickerOpen} recipientType={recipientType} recipient={recipient} recipientError={recipientFieldError} recipientMessage={recipient.trim() && (resolvedRecipient.valid || matrixResolutionPending) ? resolvedRecipient.message : ""} amount={amount} amountError={amountFieldError} formError={sendFormError} typeOpen={typeOpen} resolution={resolvedRecipient} sendState={sendState} onSearchAssets={setAssetSearch} onToggleAssets={setAssetPickerOpen} onSelectAsset={(asset) => { chooseNetworkAsset(asset); setAssetSearch(""); }} onChooseType={chooseType} onToggleTypes={setTypeOpen} onRecipient={(value) => { updateRecipient(value); setRecipientTouched(false); }} onRecipientBlur={() => setRecipientTouched(true)} onAmount={updateAmount} onAmountBlur={() => setAmountTouched(true)} onMax={() => { updateAmount(currentAsset ? displayAmount(networkMode ? currentNetworkAsset?.balance ?? null : currentDemoAsset.balance, currentAsset.decimals) : ""); setAmountTouched(true); }} onContinue={continueSend} onCycleDemo={() => setDemoAssetIndex((value) => (value + 1) % demoAssets.length)} onClear={() => updateRecipient("")} />}
        {page === "assets" && <AssetsPage networkMode={networkMode} loading={assetsLoading} error={assetsError} assets={filteredAssets} featuredAssets={assets.filter((asset) => asset.presentation.curated).slice(0, 6)} search={search} setSearch={setSearch} filter={assetFilter} setFilter={setAssetFilter} getBalanceState={getAssetBalanceState} onRetry={() => void refreshAssets()} onCreate={() => { if (!session) { openConnect(); return; } setCreateAssetOpen(true); }} onOpenDetail={setDetailAsset} />}
        {page === "swap" && <>
          <SwapPage networkMode={networkMode} networkId={network.networkId} status={network.status} serviceId={serviceId} locus={locus} assets={assets} pools={pools} poolLoading={poolsQuery.isLoading} poolError={poolsError} sessionOwner={sessionOwner} connectionId={session?.connectionId ?? null} isScopeCurrent={isLiquidityScopeCurrent} canPerformAuthorizedAction={canPerformAuthorizedAction} authorizationWaitMessage={authorizationWaitMessage()} onConnect={openConnect} onApplied={recordSwap} onNotify={notify} onTransactionNotice={publishTransactionNotice} onRefreshAssets={refreshAssets} onRefreshPools={refreshPools} getBalanceState={getAssetBalanceState} />
        </>}
        {(page === "liquidity" || page === "liquidity-new") && <LiquidityPage key={page} view={page === "liquidity-new" ? "new" : "home"} initialTab={liquidityTab} initialPair={{ assetA: new URLSearchParams(window.location.search).get("assetA") ?? "", assetB: new URLSearchParams(window.location.search).get("assetB") ?? "" }} assets={assets} pools={pools} poolsError={poolsError} poolsLoading={poolsQuery.isLoading} locus={locus} networkId={network.networkId} serviceId={serviceId} sessionOwner={sessionOwner} connectionId={session?.connectionId ?? null} networkReady={networkMode && network.status === "ready"} canPerformAuthorizedAction={canPerformAuthorizedAction} authorizationWaitMessage={authorizationWaitMessage()} isScopeCurrent={isLiquidityScopeCurrent} onPoolsRefreshed={(next) => queryClient.setQueryData(poolListQueryKey(network.networkId, serviceId), next)} onRefreshAssets={refreshAssets} onConnect={openConnect} onNewPosition={navigateToLiquidityNew} onTabChange={updateLiquidityTab} onActionSuccess={(message) => notify(message)} onTransactionNotice={publishTransactionNotice} onClearTransactionNotice={clearTransactionNotice} onRetryPools={() => void refreshPools()} getBalanceState={getAssetBalanceState} />}
        {page === "activity" && <ActivityPage networkMode={networkMode} filter={filter} setFilter={setFilter} rows={filteredActivity} />}
      </main>
      <GlobalNotifications notices={transactionNotices} onDismiss={dismissGlobalNotice} />
      <ConnectDialog open={connectOpen} pqcScope={network.pqcScope} onClose={() => { evmBridge.cancelConnection(); setWalletConnectPending(null); setConnectOpen(false); }} onCancelMatrix={cancelMatrixSignIn} onMatrixSelected={() => setActiveSessionKind(window.localStorage, "matrix")} onConnected={(next) => { setWalletConnectPending(null); setSession(next); if (next.kind === "matrix") setPendingMatrixConnection(null); }} onConnectionPendingChange={setWalletConnectPending} onEvmConnectRequested={async () => {
        setActiveSessionKind(window.localStorage, "evm");
        setWalletConnectPending("evm");
        setEvmConnectError("");
        const reconnected = await evmBridge.beginConnection();
        // AppKit can restore a connection marker from browser storage before
        // its EIP-1193 provider is usable. Its modal then refuses to open as
        // "already connected". Clear only that stale EVM adapter connection
        // so the user can select MetaMask and authorize it again.
        if (!reconnected && appKitEvmConnected) {
          evmBridge.cancelConnection();
          await disconnectAppKit({ namespace: "eip155" });
        }
        return reconnected;
      }} onEvmConnectCancelled={() => { evmBridge.cancelConnection(); setWalletConnectPending(null); }} evmError={evmConnectError} evmAccountAvailable={Boolean(walletProvider && appKitAddress)} locus={network.locus} initialMatrixConnection={connectOpen ? pendingMatrixConnection : null} />
      <PolkadotAccountSwitchDialog open={polkadotSwitchOpen} currentAccount={session?.kind === "polkadot" ? session.address : ""} onClose={() => setPolkadotSwitchOpen(false)} onSelect={switchPolkadotAccount} />
      {networkMode && currentNetworkAsset && <ReviewDialog open={reviewOpen} asset={currentNetworkAsset} amount={amount} recipient={recipient} resolution={resolvedRecipient} onClose={() => setReviewOpen(false)} onConfirm={confirmSend} />}
      <ReceiveDialog open={receiveAsset !== null} asset={receiveAsset} session={session} onClose={() => setReceiveAsset(null)} />
      <CreateAssetDialog open={createAssetOpen} locus={networkMode ? locus : null} session={session} canPerformAuthorizedAction={canPerformAuthorizedAction} authorizationWaitMessage={authorizationWaitMessage()} networkId={network.networkId} serviceId={network.deployment?.serviceId ?? null} onClose={() => setCreateAssetOpen(false)} onCreated={() => void refreshAssets()} />
      <AssetDetailModal asset={detailAsset} networkMode={networkMode} getBalanceState={getAssetBalanceState} onClose={() => setDetailAsset(null)} onReceive={(asset) => { setDetailAsset(null); setReceiveAsset(asset); }} onSend={(asset) => { setDetailAsset(null); if (networkMode && "assetId" in asset) chooseNetworkAsset(asset); else { setDemoAssetIndex(demoAssets.indexOf(asset as DemoAsset)); navigateToPage("send"); } }} />
    </div>
    </GlobalNotificationProvider>
  );
}

function SendPage({ networkMode, status, hasSession, balanceState, asset, assets, assetSearch, assetPickerOpen, recipientType, recipient, recipientError, recipientMessage, amount, amountError, formError, typeOpen, resolution, sendState, onSearchAssets, onToggleAssets, onSelectAsset, onChooseType, onToggleTypes, onRecipient, onRecipientBlur, onAmount, onAmountBlur, onMax, onContinue, onCycleDemo, onClear }: {
  networkMode: boolean;
  status: string;
  hasSession: boolean;
  balanceState: "known" | "loading" | "failed" | "signed-out";
  asset: AssetView | DemoAsset | null;
  assets: AssetView[];
  assetSearch: string;
  assetPickerOpen: boolean;
  recipientType: RecipientType;
  recipient: string;
  recipientError: string | null;
  recipientMessage: string;
  amount: string;
  amountError: string | null;
  formError: string;
  typeOpen: boolean;
  resolution: ReturnType<typeof resolveRecipient>;
  sendState: SendState;
  onSearchAssets: (value: string) => void;
  onToggleAssets: (open: boolean) => void;
  onSelectAsset: (asset: AssetView) => void;
  onChooseType: (type: RecipientType) => void;
  onToggleTypes: (open: boolean) => void;
  onRecipient: (value: string) => void;
  onRecipientBlur: () => void;
  onAmount: (value: string) => void;
  onAmountBlur: () => void;
  onMax: () => void;
  onContinue: () => void;
  onCycleDemo: () => void;
  onClear: () => void;
}) {
  const { t, text } = useI18n();
  const decimals = asset?.decimals ?? 0;
  const balance = asset?.balance ?? null;
  const busy = sendState.status === "awaiting-signature" || sendState.status === "submitting" || sendState.status === "submitted";
  const sendLabel = sendState.status === "awaiting-signature" ? "Approve in wallet…"
    : sendState.status === "submitting" ? "Submitting…"
      : sendState.status === "submitted" ? "Waiting for best-chain inclusion…"
        : sendState.status === "best-included" ? "Review another transfer"
        : sendState.status === "applied" ? "Sent" : "Review transfer";
  return <section className="page page--narrow send-page">
    <div className="card send-card">
      <div className="send-amount-field">
        <AssetAmountInput
          className="send-asset-amount"
          selector={<AssetPicker networkMode={networkMode} asset={asset} assets={assets} search={assetSearch} open={assetPickerOpen} onOpenChange={onToggleAssets} onSearch={onSearchAssets} onSelect={onSelectAsset} onCycleDemo={onCycleDemo} variant="compact" />}
          label="Amount to send"
          balance={<AssetBalanceStatus state={!networkMode ? "known" : !hasSession ? "signed-out" : balanceState} amount={displayAmount(balance, decimals)} symbol={asset?.symbol ?? ""} />}
          id="send-amount"
          amount={amount}
          disabled={busy}
          onAmountChange={onAmount}
          onAmountBlur={onAmountBlur}
          onMax={onMax}
          maxDisabled={!asset || asset.balance === null}
          placeholder="0"
          ariaLabel="Amount to send"
          ariaInvalid={Boolean(amountError)}
          ariaDescribedBy={amountError ? "send-amount-error" : undefined}
        />
        <FieldMessage id="send-amount-error" error={amountError} />
      </div>
      <OwnershipInput type={recipientType} value={recipient} open={typeOpen} networkMode={networkMode} message={recipientMessage} valid={resolution.valid} error={recipientError} onBlur={onRecipientBlur} onType={onChooseType} onToggle={onToggleTypes} onChange={onRecipient} onClear={onClear} disabled={busy} />
      {formError && <p className="action-status action-status--error" role="alert">{text(formError)}</p>}
      <ActionButton variant="primary" icon={ArrowUpRight} fullWidth disabled={!asset || !amount.trim() || !recipient.trim() || busy || sendState.status === "applied" || (networkMode && status !== "ready")} onClick={onContinue}>{sendLabel}</ActionButton>
      {sendState.status === "failed" && !sendState.transactionId && <div className="transaction-error" role="alert">{sendState.error}</div>}
    </div>
  </section>;
}

function AssetsPage({ networkMode, loading, error, assets, featuredAssets, search, setSearch, filter, setFilter, getBalanceState, onRetry, onOpenDetail, onCreate }: { networkMode: boolean; loading: boolean; error: string; assets: (AssetView | DemoAsset)[]; featuredAssets: AssetView[]; search: string; setSearch: (value: string) => void; filter: "all" | "crypto" | "equities" | "custom"; setFilter: (value: "all" | "crypto" | "equities" | "custom") => void; getBalanceState: (asset: AssetView) => "known" | "loading" | "failed" | "signed-out"; onRetry: () => void; onOpenDetail: (asset: AssetView | DemoAsset) => void; onCreate: () => void }) {
  const { t, text } = useI18n();
  const filters = [
    { id: "all", label: <span className="asset-filter-option"><List size={16} aria-hidden="true" /><span>{t("common.all")}</span></span>, textValue: t("common.all") },
    { id: "crypto", label: <span className="asset-filter-option"><Coins size={16} aria-hidden="true" /><span>{t("common.crypto")}</span></span>, textValue: t("common.crypto") },
    { id: "equities", label: <span className="asset-filter-option"><TrendingUp size={16} aria-hidden="true" /><span>{t("common.equities")}</span></span>, textValue: t("common.equities") },
    { id: "custom", label: <span className="asset-filter-option"><Shapes size={16} aria-hidden="true" /><span>{t("common.custom")}</span></span>, textValue: t("common.custom") },
  ] as const;
  return <section className="page">
    <div className={`assets-toolbar${networkMode ? " assets-toolbar--network" : ""}`}>
      <div className="assets-toolbar-controls">
        {networkMode && <ResponsiveSelect id="asset-filter" ariaLabel={t("assets.filter")} value={filter} onValueChange={(value) => setFilter(value as typeof filter)} options={filters.map((entry) => ({ value: entry.id, label: entry.label, textValue: entry.textValue }))} />}
        <label className="assets-search"><Search size={17} aria-hidden="true" /><input className="search" aria-label={t("assets.search")} value={search} placeholder={t("assets.searchPlaceholder")} onChange={(event) => setSearch(event.target.value)} /></label>
      </div>
      {networkMode && <ActionButton className="assets-create-action" variant="secondary" icon={CirclePlus} onClick={onCreate}>Create asset</ActionButton>}
    </div>
    <div className="assets-layout"><div>
      {error && <div className="empty-state" role="alert">{text(error)}<ActionButton size="small" variant="tertiary" icon={RefreshCw} onClick={onRetry}>{t("common.tryAgain")}</ActionButton></div>}
      {loading && assets.length === 0 && <AssetListSkeleton />}
      {!error && !loading && assets.length === 0 && <div className="empty-state">{networkMode ? t("assets.noMatches") : t("assets.noDemoAssets")}</div>}
      {assets.length > 0 && <div className="card asset-list">{assets.map((entry) => {
        const isNetworkAsset = "assetIdHex" in entry;
        const id = isNetworkAsset ? entry.assetIdHex : entry.symbol;
        const balanceStatus = isNetworkAsset ? getBalanceState(entry) : "known";
        const amountText = entry.balance === null ? "" : formatAssetListAmount(entry.balance, entry.decimals);
        return <div className="asset-row" key={id}>
          <button type="button" className="asset-row-open" aria-label={t("assets.openDetails", { symbol: entry.symbol })} onClick={() => onOpenDetail(entry)}>
            {isNetworkAsset ? <AssetIcon asset={entry} size={40} /> : <span className="coin small-coin" style={{ background: entry.color }}>{entry.symbol[0]}</span>}
            <span className="asset-row-info"><strong>{entry.name}</strong><small>{entry.symbol}</small></span>
          </button>
          <span className="asset-row-balance">{!networkMode ? <strong>{amountText}</strong>
            : balanceStatus === "loading" ? <Skeleton width={82} height={17} aria-label={t("common.loadingBalance")} />
              : balanceStatus === "known" ? <strong>{amountText}</strong> : null}</span>
        </div>;
      })}</div>}
    </div><aside className="latest-assets"><h2><Sparkles size={18} aria-hidden="true" />{t("assets.featured")}</h2>{loading && featuredAssets.length === 0 ? <FeaturedAssetsSkeleton /> : <div className="card latest-list">{featuredAssets.length === 0 ? <div className="empty-state">{t("assets.curatedEmpty")}</div> : featuredAssets.map((asset) => <button type="button" className="latest-asset" key={asset.assetIdHex} onClick={() => onOpenDetail(asset)}><AssetIcon asset={asset} size={36} /><span><strong>{asset.symbol}</strong><small>{asset.name} · {text(asset.presentation.badge)}</small></span><span className="latest-chevron">›</span></button>)}</div>}</aside></div>
  </section>;
}

function AssetListSkeleton() {
  const { t } = useI18n();
  return <div className="card asset-list asset-list-skeleton" aria-label={t("assets.loading")} aria-busy="true">{Array.from({ length: 5 }, (_, index) => <div className="asset-row" key={index}><Skeleton circle width={40} height={40} /><span className="asset-row-info"><Skeleton width="58%" height={18} /></span><span className="asset-row-balance"><Skeleton width={90} height={18} /></span></div>)}</div>;
}

function FeaturedAssetsSkeleton() {
  const { t } = useI18n();
  return <div className="card latest-list latest-list-skeleton" aria-label={t("assets.loading")} aria-busy="true">{Array.from({ length: 3 }, (_, index) => <div className="latest-asset" key={index} aria-hidden="true"><Skeleton circle width={36} height={36} /><span><Skeleton width={58} height={14} /><Skeleton width="76%" height={12} /></span><Skeleton width={12} height={20} /></div>)}</div>;
}

function AssetDetailModal({ asset, networkMode, getBalanceState, onClose, onReceive, onSend }: { asset: AssetView | DemoAsset | null; networkMode: boolean; getBalanceState: (asset: AssetView) => "known" | "loading" | "failed" | "signed-out"; onClose: () => void; onReceive: (asset: AssetView | DemoAsset) => void; onSend: (asset: AssetView | DemoAsset) => void }) {
  const { t } = useI18n();
  if (!asset) return null;
  const isNetworkAsset = "assetIdHex" in asset;
  const balanceState = isNetworkAsset ? getBalanceState(asset) : "known";
  const totalSupply = isNetworkAsset ? (asset.presentation.unit === "shares" ? `${formatUnits(asset.totalSupply, asset.decimals)} ${t("common.shares")}` : `${formatUnits(asset.totalSupply, asset.decimals)} ${asset.symbol}`) : t("assets.demoData");
  const balance = !isNetworkAsset ? `${displayAmount(asset.balance, asset.decimals)} ${asset.symbol}`
    : balanceState === "known" ? displayAssetAmount(asset) : balanceState === "loading" ? t("common.loadingBalance") : "";
  return <Modal open title={t("assets.details", { symbol: asset.symbol })} onClose={onClose} footer={<><ActionButton variant="secondary" icon={ArrowDownLeft} onClick={() => onReceive(asset)}>{t("common.receive")}</ActionButton><ActionButton variant="primary" icon={Send} onClick={() => onSend(asset)}>{t("common.send")}</ActionButton></>}>
    <div className="detail-modal">
      <div className="asset-detail-icon">{isNetworkAsset ? <AssetIcon asset={asset} size={64} /> : <span className="coin detail-coin" style={{ background: asset.color }}>{asset.symbol[0]}</span>}</div>
      <h2>{asset.name}</h2>
      <p className="muted">{asset.symbol}{isNetworkAsset && ` · ${asset.presentation.badge}`}</p>
      <div className="asset-detail-balance"><small>{t("common.balance")}</small><strong>{balance}</strong>
      </div>
      <details className="asset-detail-more">
        <summary>{t("assets.detailsMore")}</summary>
        <dl>
          <div><dt>{t("assets.decimals")}</dt><dd>{asset.decimals}</dd></div>
          <div><dt>{t("assets.totalSupply")}</dt><dd>{totalSupply}</dd></div>
          {!networkMode && <div><dt>{t("assets.value")}</dt><dd>{(asset as DemoAsset).value}</dd></div>}
          {isNetworkAsset && <>
            <div><dt>{t("assets.assetClass")}</dt><dd>{asset.presentation.class === "crypto" ? t("assets.classCrypto") : asset.presentation.class === "equity-demo" ? t("assets.classEquity") : t("assets.classCustom")}</dd></div>
            <div className="asset-detail-copy"><CopyableValue label={t("assets.issuer")} value={formatLocusId(asset.issuer)} layout="inline" copyPlacement="left" /></div>
            <div className="asset-detail-copy"><CopyableValue label={t("assets.assetId")} value={asset.assetIdHex} layout="inline" copyPlacement="left" /></div>
          </>}
        </dl>
        {isNetworkAsset && asset.presentation.disclosure && asset.symbol !== "DOT" && <p className="asset-detail-disclosure">{asset.presentation.iconKey === "dot" ? t("assets.disclosureDot") : asset.presentation.iconKey === "mini" ? t("assets.disclosureMini") : asset.presentation.iconKey === "usdt" ? t("assets.disclosureUsdt") : asset.presentation.class === "equity-demo" ? t("assets.disclosureEquity") : asset.presentation.disclosure}</p>}
      </details>
    </div>
  </Modal>;
}

function ActivityPage({ networkMode, filter, setFilter, rows }: { networkMode: boolean; filter: "all" | "sent" | "swap"; setFilter: (value: "all" | "sent" | "swap") => void; rows: ActivityItem[] }) {
  const { t } = useI18n();
  const filters = activityFilters(BROWSER_LOCAL_ACTIVITY_CAPABILITIES).map((entry) => {
    const Icon = entry.value === "all" ? ListFilter : entry.value === "sent" ? ArrowUpRight : ArrowLeftRight;
    const label = entry.value === "all" ? t("common.all") : entry.value === "sent" ? t("activity.sent") : t("activity.swapped");
    return { value: entry.value, label: <><Icon size={16} aria-hidden="true" /><span>{label}</span></>, textValue: label };
  });
  return <section className="page">
    {networkMode && <SegmentedControl className="activity-filter-tabs" ariaLabel={t("activity.filter")} value={filter} onValueChange={(value) => setFilter(value as typeof filter)} options={filters} />}
    {rows.length === 0
      ? <div className="card empty-state">{networkMode ? t("activity.empty") : t("activity.demoEmpty")}</div>
      : <div className="card activity-list" role="region" aria-label={t("activity.table")} tabIndex={0}><div className="activity-table" role="table" aria-label={t("activity.title")}>
        <div className="activity-row activity-row--header" role="row">
          <span role="columnheader">{t("common.type")}</span>
          <span role="columnheader">{t("common.assetOrPair")}</span>
          <span role="columnheader" className="activity-amount-heading">{t("common.amount")}</span>
          <span role="columnheader">{t("common.recipient")}</span>
          <span role="columnheader">{t("common.transaction")}</span>
        </div>
        {rows.map((entry, index) => {
          const isSwap = entry.kind === "swap";
          const key = entry.transactionId ?? `activity-${index}`;
          return <div className={`activity-row${isSwap ? " activity-row--swap" : ""}`} key={key} role="row">
            <span className={`activity-kind${isSwap ? " activity-kind--swap" : " activity-kind--sent sent"}`} role="cell">
              {isSwap ? <><ArrowLeftRight size={15} aria-hidden="true" /> {t("activity.swapped")}</> : <><ArrowUpRight size={15} aria-hidden="true" /> {t("activity.sent")}</>}
            </span>
            <strong className="activity-assets" role="cell">{isSwap ? `${entry.assetIn} → ${entry.assetOut}` : entry.asset}</strong>
            <strong className="activity-amount" role="cell">{isSwap
              ? `${activityAmount(entry.amountIn, entry.assetIn)} → ${activityAmount(entry.amountOut, entry.assetOut)}`
              : activityAmount(entry.amount, entry.asset)}</strong>
            <span className="activity-recipient" role="cell">{isSwap ? <span className="activity-empty-value">—</span> : <CopyableValue value={entry.recipient} layout="inline" />}</span>
            <span className="activity-transaction" role="cell">{entry.transactionId ? <CopyableValue value={entry.transactionId} layout="inline" /> : <span className="activity-empty-value">—</span>}</span>
          </div>;
        })}
      </div></div>}
  </section>;
}

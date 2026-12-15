import { useEffect } from "react";
import { useAppKitTheme } from "@reown/appkit/react";
import { useTheme } from "./theme/ThemeProvider.js";
import { App } from "./app.js";
import { NetworkProvider } from "./network/NetworkProvider.js";
import { SessionProvider } from "./session/SessionProvider.js";
import { WalletProvider } from "./session/WalletProvider.js";

export function Application() {
  const { resolvedTheme } = useTheme();
  const { setThemeMode } = useAppKitTheme();
  useEffect(() => {
    setThemeMode(resolvedTheme);
  }, [resolvedTheme, setThemeMode]);
  return (
    <WalletProvider>
      <NetworkProvider>
        <SessionProvider>
          <App />
        </SessionProvider>
      </NetworkProvider>
    </WalletProvider>
  );
}

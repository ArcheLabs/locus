import { Application } from "./application.js";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/tokens.css";
import "./styles.css";
import "./styles/responsive.css";
import { ThemeProvider } from "./theme/ThemeProvider.js";
import { AppErrorBoundary } from "./components/AppErrorBoundary.js";
import { I18nProvider } from "./i18n/I18nProvider.js";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <I18nProvider>
        <AppErrorBoundary>
          <Application />
        </AppErrorBoundary>
      </I18nProvider>
    </ThemeProvider>
  </StrictMode>,
);

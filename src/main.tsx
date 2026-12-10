import { Analytics } from "@vercel/analytics/react";
import { createRoot } from "react-dom/client";
import { registerSW } from 'virtual:pwa-register';
import App from "./App.tsx";
import { ThemeProvider } from "./components/theme-provider.tsx";
import "./globals.css";
import { initI18n } from "./i18n";
import { markUpdateReady, trackRegistration } from "./lib/swUpdates";

// Register the service worker. A new version that has finished downloading is remembered in
// swUpdates (not only announced), so the UI sees it even if it mounts later.
const updateSW = registerSW({
  onNeedRefresh() {
    markUpdateReady();
  },
  onRegisteredSW(_swUrl, registration) {
    trackRegistration(registration);
  },
  onOfflineReady() {
    console.log('App ready to work offline');
  },
  onRegisterError(error) {
    console.error('SW registration error', error);
  },
});

// Make updateSW available globally for the PWA hook
window.updateSW = updateSW;

if (import.meta.env.DEV) {
  // Exposes `__thothStress(n)` in the console for renderer load tests.
  void import("./lib/stress-diagram-generator").then((module) => module.registerStressHelper());
}

// The interface language (and its direction) is set before the first render, so the page never
// paints in English first and then switches.
void initI18n()
  .catch((error) => console.error("Translation setup failed; showing English", error))
  .then(() => {
    createRoot(document.getElementById("root")!).render(
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
        <App />
        <Analytics />
      </ThemeProvider>
    );
  });
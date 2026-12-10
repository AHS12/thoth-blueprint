import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useLocaleDirection } from "@/i18n/hooks";
import { DirectionProvider } from "@radix-ui/react-direction";
import { useTranslation } from "react-i18next";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Suspense, lazy, useState } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { LoadingSpinner } from "./components/LoadingSpinner";
import { PWAInstallPrompt } from "./components/PWAInstallPrompt";
import { PWAStatus } from "./components/PWAStatus";
import { StoreInitializer } from "./components/StoreInitializer";

const queryClient = new QueryClient();

const Index = lazy(() => import("./pages/Index"));
const NotFound = lazy(() => import("./pages/NotFound"));

const App = () => {
  const [isInstallPromptForced, setIsInstallPromptForced] = useState(false);
  // Radix menus, selects, sliders and tabs follow the interface direction (Arabic and Persian are RTL).
  const dir = useLocaleDirection();
  const { t } = useTranslation();

  return (
    <QueryClientProvider client={queryClient}>
      <DirectionProvider dir={dir}>
      <TooltipProvider>
        <StoreInitializer />
        <Sonner dir={dir} position={dir === "rtl" ? "bottom-left" : "bottom-right"} containerAriaLabel={t("notifications")} />
        <PWAStatus />
        <PWAInstallPrompt
          isForced={isInstallPromptForced}
          onDismiss={() => setIsInstallPromptForced(false)}
        />
        <BrowserRouter>
          <ErrorBoundary>
          <Suspense fallback={<LoadingSpinner />}>
            <Routes>
              <Route
                path="/"
                element={<Index onInstallAppRequest={() => setIsInstallPromptForced(true)} />}
              />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
          </ErrorBoundary>
        </BrowserRouter>
      </TooltipProvider>
      </DirectionProvider>
    </QueryClientProvider>
  );
};

export default App;
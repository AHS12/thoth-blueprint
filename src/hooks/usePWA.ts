import { isUpdateReady, UPDATE_READY_EVENT } from "@/lib/swUpdates";
import { markAppInstalled } from "@/utils/pwaUtils";
import { useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform: string;
  }>;
  prompt(): Promise<void>;
}

export function usePWA() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstallable, setIsInstallable] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  // Starts from the shared flag: the update may have been found before this component mounted.
  const [updateAvailable, setUpdateAvailable] = useState(isUpdateReady);

  useEffect(() => {
    const isStandalone = window.matchMedia(
      "(display-mode: standalone)"
    ).matches;
    const isInWebAppiOS = window.navigator.standalone === true;
    const installed = isStandalone || isInWebAppiOS;

    setIsInstalled(installed);

    if (installed) {
      markAppInstalled();
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      if (!installed) {
        setIsInstallable(true);
      }
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setIsInstallable(false);
      setDeferredPrompt(null);
      markAppInstalled();
    };

    const handleSWUpdate = () => {
      setUpdateAvailable(true);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);
    window.addEventListener(UPDATE_READY_EVENT, handleSWUpdate);
    if (isUpdateReady()) setUpdateAvailable(true);

    return () => {
      window.removeEventListener(
        "beforeinstallprompt",
        handleBeforeInstallPrompt
      );
      window.removeEventListener("appinstalled", handleAppInstalled);
      window.removeEventListener(UPDATE_READY_EVENT, handleSWUpdate);
    };
  }, []);

  const installApp = async () => {
    if (!deferredPrompt) {
      alert(
        'To install this app:\n\n1. Click the menu button (⋮) in your browser\n2. Select "Install ThothBlueprint" or "Add to Home Screen"'
      );
      return false;
    }

    try {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;

      if (outcome === "accepted") {
        setDeferredPrompt(null);
        setIsInstallable(false);
        return true;
      }
      return false;
    } catch (error) {
      console.error("Error installing app:", error);
      return false;
    }
  };

  const reloadApp = () => {
    const updateSW = window.updateSW;
    if (updateSW) {
      updateSW(true);
    } else {
      window.location.reload();
    }
  };

  return {
    isInstallable,
    isInstalled,
    updateAvailable,
    installApp,
    reloadApp,
  };
}

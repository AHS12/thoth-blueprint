import { usePWA } from '@/hooks/usePWA';
import { getPromptState, savePromptState, shouldShowInstallPrompt, type PromptState } from '@/utils/pwaUtils';
import { Download, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { firstSeenAt } from '@/lib/firstRun';
import { useStore } from '@/store/store';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

interface PWAInstallPromptProps {
  isForced?: boolean;
  onDismiss?: () => void;
}

export function PWAInstallPrompt({ isForced = false, onDismiss }: PWAInstallPromptProps) {
  const { t } = useTranslation(['pwa', 'common']);
  const { isInstallable, isInstalled, installApp } = usePWA();
  const [shouldShowFromTiming, setShouldShowFromTiming] = useState(false);
  // Never on a first visit: only once someone has made a couple of diagrams or come back another day.
  const activeDiagramCount = useStore((state) => state.diagrams.reduce((n, d) => (d.deletedAt ? n : n + 1), 0));
  const seenAt = firstSeenAt();
  const isEngaged = activeDiagramCount >= 2 || (seenAt !== null && Date.now() - seenAt.getTime() > ONE_DAY_MS);

  useEffect(() => {
    if (isInstalled || !isInstallable) {
      setShouldShowFromTiming(false);
      return;
    }
    // Only set timed prompt if not forced
    if (!isForced) {
      setShouldShowFromTiming(isEngaged && shouldShowInstallPrompt());
    }
  }, [isInstallable, isInstalled, isForced, isEngaged]);

  const handleInstall = async () => {
    const success = await installApp();
    if (success) {
      if (onDismiss) onDismiss();
    }
  };

  const handleDismiss = () => {
    const currentState = getPromptState();
    let state: PromptState;

    if (currentState) {
      state = {
        ...currentState,
        dismissCount: currentState.dismissCount + 1,
        lastDismissed: Date.now(),
        dismissed: true,
      };
    } else {
      state = {
        dismissed: true,
        dismissCount: 1,
        lastDismissed: Date.now(),
        permanentlyDismissed: false,
      };
    }

    if (state.dismissCount >= 3) {
      state.permanentlyDismissed = true;
    }

    savePromptState(state);
    setShouldShowFromTiming(false); // Hide timed prompt
    if (onDismiss) onDismiss(); // Hide forced prompt
  };

  const isVisible = (isForced || shouldShowFromTiming) && !isInstalled;

  if (!isVisible) return null;

  return (
    <div className="fixed bottom-4 left-4 right-4 md:left-auto md:right-4 md:w-80 bg-background border rounded-lg shadow-lg p-4 z-50">
      <div className="flex items-start gap-3">
        <Download className="h-5 w-5 text-primary mt-0.5" />
        <div className="flex-1">
          <h3 className="font-semibold text-sm">{t('install.title')}</h3>
          <p className="text-xs text-muted-foreground mt-1">
            {t('install.description')}
          </p>
          <div className="flex gap-2 mt-3">
            <button
              onClick={handleInstall}
              className="px-3 py-1.5 bg-primary text-primary-foreground text-xs rounded-md hover:bg-primary/90 transition-colors"
            >
              {t('install.install')}
            </button>
            <button
              onClick={handleDismiss}
              className="px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              {t('install.notNow')}
            </button>
          </div>
        </div>
        <button
          onClick={handleDismiss}
          aria-label={t('common:actions.dismiss')}
          className="text-muted-foreground hover:text-foreground transition-colors"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
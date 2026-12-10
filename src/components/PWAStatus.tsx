import { WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

export function PWAStatus() {
  const { t } = useTranslation('pwa');
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [swRegistered, setSWRegistered] = useState(false);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistration().then((registration) => {
        setSWRegistered(!!registration);
      });
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Online is the normal state and says nothing; going offline shows a small chip at the top
  // centre, clear of the canvas toolbar and the sidebar.
  if (isOnline) return null;
  return (
    <div
      role="status"
      className="fixed top-1.5 left-1/2 -translate-x-1/2 z-50 flex items-center gap-1.5 rounded-full border bg-background/95 px-2.5 py-0.5 text-xs text-warning shadow-sm"
      title={swRegistered ? t('status.offlineReady') : t('status.offline')}
    >
      <WifiOff className="h-3 w-3" aria-hidden />
      {t('status.offline')}
    </div>
  );
}
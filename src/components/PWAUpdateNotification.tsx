import { Button } from '@/components/ui/button';
import { usePWA } from '@/hooks/usePWA';
import { RefreshCw, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

interface PWAUpdateNotificationProps {
  onUpdateNow: () => void;
}

export function PWAUpdateNotification({ onUpdateNow }: PWAUpdateNotificationProps) {
  const { t } = useTranslation('pwa');
  const { updateAvailable } = usePWA();
  const [dismissed, setDismissed] = useState(false);

  if (!updateAvailable || dismissed) return null;

  const handleUpdate = () => {
    onUpdateNow();
    setDismissed(true);
  };

  return (
    <div role="status" className="fixed top-4 left-4 right-4 md:left-auto md:right-4 md:w-80 bg-background border rounded-lg shadow-lg p-4 z-50">
      <div className="flex items-start gap-3">
        <RefreshCw className="h-5 w-5 text-info mt-0.5" aria-hidden />
        <div className="flex-1">
          <h3 className="font-semibold text-sm">{t('updateNotice.title')}</h3>
          <p className="text-xs text-muted-foreground mt-1">
            {t('updateNotice.description')}
          </p>
          <div className="flex gap-2 mt-3">
            <Button size="sm" className="h-7 text-xs" onClick={handleUpdate}>
              {t('updateNotice.updateNow')}
            </Button>
            <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setDismissed(true)}>
              {t('updateNotice.later')}
            </Button>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label={t('updateNotice.dismiss')}
          className="text-muted-foreground hover:text-foreground transition-colors"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
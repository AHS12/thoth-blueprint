import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { usePWA } from '@/hooks/usePWA';
import { checkForUpdate, isUpdateReady } from '@/lib/swUpdates';
import { AlertCircle, CheckCircle, Loader2, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

const appVersion = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0';
const gitHash = typeof __GIT_HASH__ !== 'undefined' ? __GIT_HASH__ : '';
const displayVersion = gitHash && gitHash !== 'N/A' ? `${appVersion} (${gitHash})` : appVersion;

interface UpdateDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}

type UpdateStatus =
  | 'idle' | 'checking' | 'downloading' | 'no-update' | 'update-found' | 'restarting'
  | 'offline' | 'unavailable' | 'error';

export function UpdateDialog({ isOpen, onOpenChange }: UpdateDialogProps) {
  const { t } = useTranslation('pwa');
  const { updateAvailable, reloadApp } = usePWA();
  const [status, setStatus] = useState<UpdateStatus>(() => (isUpdateReady() ? 'update-found' : 'idle'));
  // Each check gets a number; a result that arrives after the dialog closed or a newer check began
  // is dropped, so it can't overwrite what the dialog shows now.
  const checkRun = useRef(0);

  useEffect(() => {
    if (updateAvailable) {
      setStatus((current) => (current === 'restarting' ? current : 'update-found'));
    }
  }, [updateAvailable]);

  // Asks the server for a newer version (not just whether one was already downloaded).
  const runCheck = async () => {
    const run = ++checkRun.current;
    setStatus('checking');
    const result = await checkForUpdate(() => {
      if (run === checkRun.current) setStatus('downloading');
    });
    if (run !== checkRun.current) return;
    setStatus(
      result === 'update' ? 'update-found'
        : result === 'none' ? 'no-update'
          : result,
    );
  };

  useEffect(() => {
    if (isOpen) {
      // Opening the dialog checks straight away; a version that is already downloaded shows at once.
      if (isUpdateReady()) setStatus('update-found');
      else void runCheck();
      return;
    }
    checkRun.current += 1;
    // Reset after the closing animation; cancelled if the dialog opens again first.
    const timer = window.setTimeout(() => setStatus(isUpdateReady() ? 'update-found' : 'idle'), 300);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  const handleUpdate = () => {
    setStatus('restarting');
    reloadApp();
  };

  const renderStatus = () => {
    switch (status) {
      case 'checking':
        return (
          <div className="flex items-center justify-center text-muted-foreground">
            <Loader2 className="h-4 w-4 me-2 animate-spin" />
            {t('updateDialog.checking')}
          </div>
        );
      case 'downloading':
        return (
          <div className="flex items-center justify-center text-muted-foreground">
            <Loader2 className="h-4 w-4 me-2 animate-spin" />
            {t('updateDialog.downloading')}
          </div>
        );
      case 'restarting':
        return (
          <div className="flex items-center justify-center text-muted-foreground">
            <Loader2 className="h-4 w-4 me-2 animate-spin" />
            {t('updateDialog.restarting')}
          </div>
        );
      case 'no-update':
        return (
          <div className="flex items-center justify-center text-success">
            <CheckCircle className="h-4 w-4 me-2" />
            {t('updateDialog.noUpdate')}
          </div>
        );
      case 'update-found':
        return (
          <div className="flex items-center justify-center text-info">
            <AlertCircle className="h-4 w-4 me-2" />
            {t('updateDialog.updateFound')}
          </div>
        );
      case 'offline':
        return (
          <div className="flex items-center justify-center text-warning" role="alert">
            <AlertCircle className="h-4 w-4 me-2" />
            {t('updateDialog.offline')}
          </div>
        );
      case 'unavailable':
        return (
          <div className="flex items-center justify-center text-muted-foreground" role="alert">
            <AlertCircle className="h-4 w-4 me-2" />
            {t('updateDialog.unavailable')}
          </div>
        );
      case 'error':
        return (
          <div className="flex items-center justify-center text-warning" role="alert">
            <AlertCircle className="h-4 w-4 me-2" />
            {t('updateDialog.error')}
          </div>
        );
      case 'idle':
      default:
        return null;
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('updateDialog.title')}</DialogTitle>
          <DialogDescription>
            {t('updateDialog.description')}
          </DialogDescription>
        </DialogHeader>
        <div className="py-4 space-y-4">
          {appVersion && appVersion !== '0.0.0' && (
            <div className="text-sm text-center">
              <Trans
                ns="pwa"
                i18nKey="updateDialog.currentVersion"
                values={{ version: displayVersion }}
                components={{ version: <span className="font-semibold" /> }}
              />
            </div>
          )}
          <div className="min-h-6 flex items-center justify-center text-center text-sm">
            {renderStatus()}
          </div>
        </div>
        <DialogFooter>
          {status === 'update-found' || status === 'restarting' ? (
            <Button onClick={handleUpdate} disabled={status === 'restarting'} className="w-full">
              <RefreshCw className="h-4 w-4 me-2" />
              {t('updateDialog.updateAndRestart')}
            </Button>
          ) : (
            <Button
              onClick={() => void runCheck()}
              disabled={status === 'checking' || status === 'downloading'}
              className="w-full"
            >
              {status === 'checking' || status === 'downloading' ? t('updateDialog.checkingButton') : t('updateDialog.title')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
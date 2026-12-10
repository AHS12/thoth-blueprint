import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { usePWA } from '@/hooks/usePWA';
import { checkForUpdate } from '@/lib/swUpdates';
import { AlertCircle, CheckCircle, Loader2, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';

const appVersion = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0';
const gitHash = typeof __GIT_HASH__ !== 'undefined' ? __GIT_HASH__ : '';
const displayVersion = gitHash && gitHash !== 'N/A' ? `${appVersion} (${gitHash})` : appVersion;

interface UpdateDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}

type UpdateStatus = 'idle' | 'checking' | 'no-update' | 'update-found' | 'offline' | 'unavailable' | 'error';

export function UpdateDialog({ isOpen, onOpenChange }: UpdateDialogProps) {
  const { updateAvailable, reloadApp } = usePWA();
  const [status, setStatus] = useState<UpdateStatus>('idle');

  useEffect(() => {
    if (updateAvailable) {
      setStatus('update-found');
    }
  }, [updateAvailable]);

  useEffect(() => {
    if (!isOpen) {
      setTimeout(() => setStatus('idle'), 300);
    }
  }, [isOpen]);

  // Asks the server for a newer version (not just whether one was already downloaded).
  const handleCheckForUpdate = async () => {
    setStatus('checking');
    const result = await checkForUpdate();
    setStatus(
      result === 'update' ? 'update-found'
        : result === 'none' ? 'no-update'
          : result,
    );
  };

  const renderStatus = () => {
    switch (status) {
      case 'checking':
        return (
          <div className="flex items-center justify-center text-muted-foreground">
            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            Checking for updates...
          </div>
        );
      case 'no-update':
        return (
          <div className="flex items-center justify-center text-success">
            <CheckCircle className="h-4 w-4 mr-2" />
            You are on the latest version.
          </div>
        );
      case 'update-found':
        return (
          <div className="flex items-center justify-center text-info">
            <AlertCircle className="h-4 w-4 mr-2" />
            A new version is ready to install.
          </div>
        );
      case 'offline':
        return (
          <div className="flex items-center justify-center text-warning" role="alert">
            <AlertCircle className="h-4 w-4 mr-2" />
            You&apos;re offline. Connect to the internet to check for updates.
          </div>
        );
      case 'unavailable':
        return (
          <div className="flex items-center justify-center text-muted-foreground" role="alert">
            <AlertCircle className="h-4 w-4 mr-2" />
            Updates aren&apos;t available in this browser window. Reload the page to get the latest version.
          </div>
        );
      case 'error':
        return (
          <div className="flex items-center justify-center text-warning" role="alert">
            <AlertCircle className="h-4 w-4 mr-2" />
            Couldn&apos;t check for updates. Check your connection and try again.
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
          <DialogTitle>Check for Updates</DialogTitle>
          <DialogDescription>
            The app also checks on its own while it's open, and shows a notice when a new version is ready.
          </DialogDescription>
        </DialogHeader>
        <div className="py-4 space-y-4">
          {appVersion && appVersion !== '0.0.0' && (
            <div className="text-sm text-center">
              Current Version: <span className="font-semibold">{displayVersion}</span>
            </div>
          )}
          <div className="min-h-6 flex items-center justify-center text-center text-sm">
            {renderStatus()}
          </div>
        </div>
        <DialogFooter>
          {status === 'update-found' ? (
            <Button onClick={reloadApp} className="w-full">
              <RefreshCw className="h-4 w-4 mr-2" />
              Update and Restart
            </Button>
          ) : (
            <Button onClick={handleCheckForUpdate} disabled={status === 'checking'} className="w-full">
              {status === 'checking' ? 'Checking...' : 'Check for Updates'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
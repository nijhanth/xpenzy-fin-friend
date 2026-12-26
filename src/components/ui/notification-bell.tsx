import { useState, useEffect, useCallback } from 'react';
import { Bell, BellOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useNoteReminders } from '@/hooks/useNoteReminders';
import { loadNotificationPrefs } from '@/lib/notificationCenter';
import { getPushConnectionStatus, syncPushSubscription } from '@/lib/pushNotifications';
import { toast } from 'sonner';

/**
 * Home bell. Shows the same real connection state as Settings →
 * Notifications (permission + subscription on this phone + server
 * registration). It previously showed "enabled" from permission
 * alone and its tap only requested permission — it never created a
 * push subscription, so closed-app alerts still never arrived.
 */
export const NotificationBell = () => {
  const [connected, setConnected] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  // Initialize note reminders hook
  useNoteReminders();

  const refresh = useCallback(async () => {
    try {
      const status = await getPushConnectionStatus();
      setConnected(status.connected);
    } catch {
      setConnected(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const handleClick = async () => {
    if (busy) return;
    if (connected) {
      toast.success('This phone is connected — Xpenzy alerts will arrive even when the app is closed.');
      return;
    }
    if (typeof Notification === 'undefined') {
      toast.error('Install Xpenzy to Home Screen first, then enable notifications in Settings.');
      return;
    }
    setBusy(true);
    try {
      const result = await Notification.requestPermission();
      if (result !== 'granted') {
        toast.error('Notifications are blocked. Allow them in phone/browser settings, then try again.');
        return;
      }
      const synced = await syncPushSubscription(loadNotificationPrefs());
      if (synced.ok) {
        toast.success('This phone: Connected. Alerts will arrive even when the app is closed.');
      } else {
        toast.error(synced.reason || 'Allowed, but this phone could not be connected. Try Settings → Notifications.');
      }
    } finally {
      setBusy(false);
      void refresh();
    }
  };

  return (
    <Button
      variant="ghost"
      size="icon"
      className="rounded-full glass-card relative"
      onClick={() => void handleClick()}
      disabled={busy}
      title={connected ? 'Notifications connected on this phone' : 'Connect notifications on this phone'}
      aria-label={connected ? 'Notifications connected on this phone' : 'Connect notifications on this phone'}
    >
      {connected ? (
        <Bell className="w-5 h-5 text-primary" />
      ) : (
        <BellOff className="w-5 h-5 text-muted-foreground" />
      )}
      {connected && (
        <span className="absolute top-1 right-1 w-2 h-2 bg-primary rounded-full animate-pulse" />
      )}
    </Button>
  );
};

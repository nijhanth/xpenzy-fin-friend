export const requestNotificationPermission = async (): Promise<boolean> => {
  if (!('Notification' in window)) {
    console.warn('This browser does not support notifications');
    return false;
  }

  if (Notification.permission === 'granted') {
    return true;
  }

  if (Notification.permission !== 'denied') {
    const permission = await Notification.requestPermission();
    return permission === 'granted';
  }

  return false;
};

export const showPushNotification = async (
  title: string,
  options?: NotificationOptions
): Promise<void> => {
  const hasPermission = await requestNotificationPermission();
  
  if (!hasPermission) {
    console.warn('Notification permission not granted');
    return;
  }

  try {
    // Check if service worker is ready
    if ('serviceWorker' in navigator && 'PushManager' in window) {
      const registration = await navigator.serviceWorker.ready;
      
      await registration.showNotification(title, {
        icon: '/icon-192x192.png',
        badge: '/icon-192x192.png',
        ...options,
      });
    } else {
      // Fallback to regular notification
      new Notification(title, {
        icon: '/icon-192x192.png',
        badge: '/icon-192x192.png',
        ...options,
      });
    }
  } catch (error) {
    console.error('Failed to show notification:', error);
  }
};

// NOTE: push subscription lives in src/lib/pushNotifications.ts
// (syncPushSubscription) with the real VAPID key and server
// registration. A placeholder-key subscribe helper used to live
// here; it had no callers and subscribing with the wrong key would
// have broken the real subscription, so it was removed (Batch 4).

export type PushPermissionState = NotificationPermission | 'unsupported';

let swRegistration: ServiceWorkerRegistration | null = null;

export async function registerNotificationWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  try {
    swRegistration = await navigator.serviceWorker.register('/sw.js');
    return swRegistration;
  } catch {
    return null;
  }
}

export function getNotificationPermission(): PushPermissionState {
  if (!('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<PushPermissionState> {
  if (!('Notification' in window)) return 'unsupported';
  const result = await Notification.requestPermission();
  if (result === 'granted') {
    await registerNotificationWorker();
  }
  return result;
}

export async function sendPushNotification(options: {
  title: string;
  body: string;
  channelId: string;
  callId: string;
  urgent?: boolean;
}) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;

  const notifData = {
    body: options.body,
    tag: `suaraloka-${options.callId}`,
    requireInteraction: Boolean(options.urgent),
    data: {
      channelId: options.channelId,
      callId: options.callId,
    },
  };

  try {
    if (!swRegistration && 'serviceWorker' in navigator) {
      swRegistration = await navigator.serviceWorker.ready;
    }
    if (swRegistration && 'showNotification' in swRegistration) {
      await swRegistration.showNotification(options.title, notifData);
      return;
    }
  } catch {
    // Fallback ke Notification API langsung
  }

  try {
    new Notification(options.title, notifData);
  } catch {
    // Diabaikan jika diblokir oleh kebijakan browser
  }
}

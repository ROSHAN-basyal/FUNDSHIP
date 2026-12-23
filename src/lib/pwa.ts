import { request } from './api';
import { isAndroid, isApple } from './browser';

type InstallPromptEvent = Event & {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
};

let installPrompt: InstallPromptEvent | null = null;

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installPrompt = event as InstallPromptEvent;
    window.dispatchEvent(new Event('fundship-install-changed'));
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    window.dispatchEvent(new Event('fundship-install-changed'));
  });
}

export function registerFundshipServiceWorker() {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js', { scope: '/' });
  }, { once: true });
}

export function isStandalonePwa() {
  return matchMedia('(display-mode: standalone)').matches
    || Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
}

/** How this browser installs the app: it can ask by itself, or you do it from its menu. */
export function installWay(): 'ask' | 'menu' | undefined {
  if (isStandalonePwa()) return undefined;
  if (installPrompt) return 'ask';
  return isApple || isAndroid ? 'menu' : undefined;
}

export async function installPwa() {
  if (!installPrompt) return;
  const asking = installPrompt;
  // The browser lets every question be asked only once.
  installPrompt = null;
  await asking.prompt();
  await asking.userChoice;
  window.dispatchEvent(new Event('fundship-install-changed'));
}

function applicationServerKey(value: string) {
  const padded = `${value}${'='.repeat((4 - value.length % 4) % 4)}`.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded);
  return Uint8Array.from(raw, character => character.charCodeAt(0));
}

export type WebPushState = {
  available: boolean;
  configured: boolean;
  permission: NotificationPermission | 'unsupported';
  subscribed: boolean;
  explanation?: string;
};

export async function webPushState(): Promise<WebPushState> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return {
      available: false,
      configured: false,
      permission: 'unsupported',
      subscribed: false,
      explanation: isApple && !isStandalonePwa()
        ? 'Works once it’s on your Home Screen'
        : 'This browser can’t show notifications.',
    };
  }
  try {
    const config = await request<{ supported: boolean; publicKey: string | null; subscribed: boolean }>('/push/config');
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) {
      return {
        available: true,
        configured: false,
        permission: Notification.permission,
        subscribed: false,
        explanation: 'Available once the app is deployed.',
      };
    }
    const subscription = await registration.pushManager.getSubscription();
    return {
      available: true,
      configured: config.supported,
      permission: Notification.permission,
      subscribed: Boolean(subscription && config.subscribed),
      explanation: config.supported ? undefined : 'Not set up on this server yet.',
    };
  } catch (error) {
    return {
      available: true,
      configured: false,
      permission: Notification.permission,
      subscribed: false,
      explanation: error instanceof Error ? error.message : 'Couldn’t check notifications.',
    };
  }
}

export async function enableNotifications() {
  // First, because iPhones only ask right after a tap, not after waiting for the server.
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Allow notifications for Fundship in your settings first.');
  const config = await request<{ supported: boolean; publicKey: string | null }>('/push/config');
  if (!config.supported || !config.publicKey) throw new Error('Notifications aren’t set up on this server yet.');
  const registration = await navigator.serviceWorker.getRegistration()
    || await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  const existing = await registration.pushManager.getSubscription();
  const subscription = existing || await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: applicationServerKey(config.publicKey),
  });
  await request('/push/subscribe', {
    method: 'POST',
    body: JSON.stringify({ subscription: subscription.toJSON() }),
  });
}

export async function disableNotifications() {
  const registration = await navigator.serviceWorker?.getRegistration();
  const subscription = await registration?.pushManager?.getSubscription();
  if (!subscription) return;
  // Also without a connection: the server forgets a subscription once it stops working.
  await request('/push/subscribe', {
    method: 'DELETE',
    body: JSON.stringify({ endpoint: subscription.endpoint }),
  }).catch(() => undefined);
  await subscription.unsubscribe();
}

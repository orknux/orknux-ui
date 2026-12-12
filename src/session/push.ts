import { addPushDevice, fetchPushPublicKey } from '../api/push';

/**
 * This browser and push: whether it can, whether it is on, and switching it
 * on. A phone's browser can, which is the point - an agent's reminder then
 * arrives in a pocket. iPhone only once Orknux is on the home screen; Safari
 * in a tab offers no push at all, and the page says so rather than offering a
 * switch that does nothing.
 */
export function pushSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

async function registration(): Promise<ServiceWorkerRegistration> {
  return navigator.serviceWorker.register('/sw.js', { scope: '/' });
}

/** The subscription this browser holds now, or null. */
export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const held = await navigator.serviceWorker.getRegistration('/');
  return held ? held.pushManager.getSubscription() : null;
}

function bytesOf(base64url: string): Uint8Array {
  const padded = base64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob(padded);
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

function base64urlOf(buffer: ArrayBuffer | null): string {
  if (buffer === null) return '';
  return btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** What the browser says it is, for the list of devices: "Android, Chrome". */
export function deviceLabel(): string {
  const agent = navigator.userAgent;
  const system = /Android/.test(agent) ? 'Android' : /iPhone|iPad/.test(agent) ? 'iPhone' : /Windows/.test(agent) ? 'Windows' : /Mac OS/.test(agent) ? 'Mac' : /Linux/.test(agent) ? 'Linux' : 'Device';
  const browser = /Edg\//.test(agent) ? 'Edge' : /Firefox\//.test(agent) ? 'Firefox' : /Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : 'Browser';
  return `${system}, ${browser}`;
}

/**
 * Asks for permission, subscribes with the server's key and tells the server.
 * Throws in words where the browser or the person said no.
 */
export async function switchOnPush(): Promise<void> {
  if (!pushSupported()) throw new Error('This browser cannot receive notifications.');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notifications are blocked for this site in the browser’s settings.');
  const held = await registration();
  await navigator.serviceWorker.ready;
  const key = await fetchPushPublicKey();
  const subscription =
    (await held.pushManager.getSubscription()) ??
    (await held.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytesOf(key) as BufferSource }));
  await addPushDevice(
    subscription.endpoint,
    base64urlOf(subscription.getKey('p256dh')),
    base64urlOf(subscription.getKey('auth')),
    deviceLabel(),
  );
}

/** Unsubscribes this browser; the server forgets it the next time it pushes, or now through the list. */
export async function switchOffPushHere(): Promise<void> {
  const subscription = await currentSubscription();
  await subscription?.unsubscribe();
}

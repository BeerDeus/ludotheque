// Notifications push : abonnement de l'appareil (Web Push + clé VAPID publique stockée dans pushConfig/public).
// L'envoi est fait par la CI (scripts/notify.mjs, workflow « Notifications » toutes les heures).
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from './firebase';

export type PushState = 'unsupported' | 'ios-install' | 'denied' | 'off' | 'on';

const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

export function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

const subId = async (endpoint: string) => {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  return Array.from(new Uint8Array(h).slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('');
};

const b64ToBytes = (b64: string) => {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

export async function pushState(): Promise<PushState> {
  if (!pushSupported()) return isIos() && !isStandalone() ? 'ios-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

export async function enablePush(uid: string, familyId: string) {
  if (!pushSupported()) throw new Error('Notifications non prises en charge sur ce navigateur.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Autorisation refusée : réactive-la dans les réglages du navigateur.');
  const cfg = await getDoc(doc(db, 'pushConfig', 'public'));
  const key = cfg.exists() ? (cfg.data().publicKey as string) : '';
  if (!key) throw new Error('Notifications pas encore configurées côté serveur (clé VAPID absente).');
  const reg = await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) }));
  const json = sub.toJSON();
  await setDoc(doc(db, 'users', uid, 'pushSubs', await subId(sub.endpoint)), {
    endpoint: sub.endpoint,
    keys: json.keys ?? {},
    familyId,
    ua: navigator.userAgent.slice(0, 200),
    createdAt: serverTimestamp(),
  });
}

export async function disablePush(uid: string) {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await deleteDoc(doc(db, 'users', uid, 'pushSubs', await subId(sub.endpoint))).catch(() => {});
  await sub.unsubscribe();
}

/** Notification locale (vérifie l'affichage sur cet appareil, sans passer par le serveur) */
export async function testPush() {
  const reg = await navigator.serviceWorker.ready;
  await reg.showNotification('Ludothèque', { body: 'Les notifications fonctionnent sur cet appareil 🎲', icon: '/pwa-192.png', tag: 'test' });
}

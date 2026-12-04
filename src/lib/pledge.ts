// Pledges (statut « pledged ») : rappels de mise à jour d'adresse avant le verrouillage, export calendrier.
import { updateGame } from './games';
import type { Game, PledgeInfo } from './types';

const DAY = 86_400_000;
/** fenêtre d'alerte avant le verrouillage des adresses */
export const LOCK_WARN_DAYS = 30;

const parse = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T23:59:59`) : null);

export const daysUntil = (d?: string, now = Date.now()) => {
  const t = parse(d);
  return t ? Math.ceil((t.getTime() - now) / DAY) : null;
};

export interface PledgeAlert {
  game: Game;
  /** jours avant verrouillage (négatif = passé), null si date inconnue */
  days: number | null;
  urgent: boolean;
  reason: 'moved' | 'lock';
}

/**
 * Pledges dont l'adresse est à (re)vérifier :
 * - marqués « adresse à refaire » (addressOk === false, ex. après un déménagement) ;
 * - verrouillage des adresses dans moins de 30 jours (ou passé depuis < 15 j) sans confirmation.
 */
export function pledgeAlerts(games: Game[], now = Date.now()): PledgeAlert[] {
  const out: PledgeAlert[] = [];
  for (const g of games) {
    if (g.status !== 'pledged') continue;
    const p = g.pledge ?? {};
    if (p.addressOk === true) continue;
    const days = daysUntil(p.addressLock, now);
    const lockSoon = days != null && days <= LOCK_WARN_DAYS && days >= -14;
    if (p.addressOk === false || lockSoon) {
      out.push({ game: g, days, urgent: days != null && days <= 7, reason: p.addressOk === false ? 'moved' : 'lock' });
    }
  }
  return out.sort((a, b) => (a.days ?? 999) - (b.days ?? 999));
}

export const savePledge = (fid: string, g: Game, patch: Partial<PledgeInfo>) => {
  const next: Record<string, unknown> = { ...(g.pledge ?? {}), ...patch };
  for (const k of Object.keys(next)) if (next[k] === undefined || next[k] === '' || Number.isNaN(next[k])) delete next[k];
  return updateGame(fid, g.id, { pledge: next as PledgeInfo });
};

/** « J'ai déménagé » : toutes les adresses de pledge sont à refaire */
export const markMoved = (fid: string, games: Game[]) =>
  Promise.all(games.filter((g) => g.status === 'pledged').map((g) => savePledge(fid, g, { addressOk: false })));

const icsDate = (d: string) => d.replace(/-/g, '');
const icsEscape = (s: string) => s.replace(/[\\;,]/g,(m) => `\\${m}`).replace(/\n/g, '\\n');

/** Fichier .ics : verrouillage des adresses, rappels 7 jours et 1 jour avant (ouvert par l'appli Calendrier du téléphone) */
export function downloadLockIcs(g: Game) {
  const lock = g.pledge?.addressLock;
  if (!lock) return;
  const next = new Date(`${lock}T12:00:00`);
  next.setDate(next.getDate() + 1);
  const end = next.toISOString().slice(0, 10);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const desc = [
    `Vérifier / mettre à jour l'adresse de livraison du pledge « ${g.name} » avant le verrouillage.`,
    g.pledge?.managerUrl ? `Pledge manager : ${g.pledge.managerUrl}` : g.url ? `Campagne : ${g.url}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  const alarm = (trigger: string) => ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(`Adresse du pledge ${g.name}`)}`, `TRIGGER:${trigger}`, 'END:VALARM'];
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Ludotheque//Pledge//FR',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:pledge-${g.id}-${icsDate(lock)}@ludotheque`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${icsDate(lock)}`,
    `DTEND;VALUE=DATE:${icsDate(end)}`,
    `SUMMARY:${icsEscape(`Verrouillage adresse : ${g.name}`)}`,
    `DESCRIPTION:${icsEscape(desc)}`,
    ...(g.pledge?.managerUrl ? [`URL:${g.pledge.managerUrl}`] : []),
    ...alarm('-P7D'),
    ...alarm('-P1D'),
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `pledge-${g.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const formatPledgeAmount = (p?: PledgeInfo) =>
  p?.amount != null ? new Intl.NumberFormat('fr-FR', { style: 'currency', currency: p.currency ?? 'EUR', maximumFractionDigits: 2 }).format(p.amount) : '';

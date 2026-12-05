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

// ---------------------------------------------------------------- budget & livraisons

const MONTHS: [RegExp, number][] = [
  [/janv|jan\b|january/, 1],
  [/f[ée]vr|feb/, 2],
  [/mars|march|\bmar\b/, 3],
  [/avr|apr/, 4],
  [/\bmai\b|\bmay\b/, 5],
  [/juin|june?\b/, 6],
  [/juil|july?\b/, 7],
  [/ao[uû]t|aug/, 8],
  [/sept/, 9],
  [/oct/, 10],
  [/nov/, 11],
  [/d[ée]c/, 12],
];
const SEASONS: [RegExp, number][] = [
  [/d[ée]but|early|hiver|winter/, 3],
  [/printemps|spring/, 6],
  [/mi-|milieu|mid/, 7],
  [/[ée]t[ée]\b|summer/, 9],
  [/automne|fall|autumn/, 12],
  [/fin|late|end/, 12],
];

/** Livraison estimée en texte libre (« 2027-12 », « mars 2028 », « T2 2027 », « fin 2027 », « 2027 ») → fin de la période ; null si illisible */
export function deliveryDate(s?: string): Date | null {
  if (!s) return null;
  const t = s.toLowerCase().normalize('NFC');
  const y = t.match(/(20\d{2})/)?.[1];
  if (!y) return null;
  const year = Number(y);
  let month = 12;
  const iso = t.match(/20\d{2}-(\d{2})/);
  const q = t.match(/\b[tq]([1-4])\b/) ?? t.match(/\b([1-4])(?:er|e|ème|st|nd|rd|th)?\s*trimestre/);
  const h = t.match(/\b[sh]([12])\b/);
  if (iso) month = Number(iso[1]);
  else if (q) month = Number(q[1]) * 3;
  else if (h) month = Number(h[1]) * 6;
  else month = MONTHS.find(([re]) => re.test(t))?.[1] ?? SEASONS.find(([re]) => re.test(t))?.[1] ?? 12;
  return new Date(year, month, 0, 23, 59, 59); // dernier jour du mois
}

/** « mars 2027 » */
export const monthFr = (d: Date) => d.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });

/** nombre de mois (arrondi) entre deux dates */
export const monthsBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / (30.44 * DAY));

/** montant total d'un pledge (pledge + port) */
export const pledgeTotal = (p?: PledgeInfo) => (p?.amount ?? 0) + (p?.shipping ?? 0);

// Veille crowdfunding : collection globale `crowdfunding/{id}` (lecture seule côté app),
// alimentée par Claude via crowdfunding/campaigns.json → workflow « Crowdfunding » (cf. CLAUDE.md).
import { useEffect, useState } from 'react';
import { collection, deleteDoc, deleteField, doc, onSnapshot, serverTimestamp, setDoc, type Timestamp } from 'firebase/firestore';
import { db } from './firebase';
import type { PlayMode } from './types';

export type Platform = 'kickstarter' | 'gamefound' | 'ulule' | 'backerkit' | 'kisskiss' | 'autre';
export type CampaignStatus = 'live' | 'upcoming' | 'late' | 'ended';
/** yes = VF dans la campagne ; later = VF annoncée (éditeur FR, retail) ; no = VO seulement */
export type FrenchAvailability = 'yes' | 'later' | 'unknown' | 'no';

export interface Pledge {
  name: string;
  price: number;
  /** défaut EUR */
  currency?: string;
  note?: string;
}

/** Vérifications faites par Claude lors de la veille */
export interface Verified {
  /** YYYY-MM-DD */
  at: string;
  /** ce qui a été vérifié et où (« dates, contributeurs (API Gamefound) ») */
  checks: string[];
  /** ce qui reste à confirmer */
  unverified?: string[];
}

export type Theme = 'medieval' | 'fantasy' | 'pirate' | 'antique' | 'historique' | 'western' | 'horreur' | 'contemporain' | 'futuriste';
export const THEME_LABEL: Record<Theme, string> = {
  medieval: 'Médiéval',
  fantasy: 'Fantasy',
  pirate: 'Pirates',
  antique: 'Antiquité',
  historique: 'Historique',
  western: 'Western',
  horreur: 'Horreur',
  contemporain: 'Contemporain',
  futuriste: 'Futuriste',
};
/** thèmes favoris de l'utilisateur (mis en avant) */
export const FAVORITE_THEMES: Theme[] = ['medieval', 'fantasy', 'pirate'];

export interface Campaign {
  id: string;
  name: string;
  platform: Platform;
  url: string;
  publisher?: string;
  status: CampaignStatus;
  /** YYYY-MM-DD ou ISO */
  startsAt?: string;
  endsAt?: string;
  /** markdown : thème, mécaniques, ce qui le distingue */
  summary: string;
  /** markdown : pourquoi ça peut plaire (lien avec les jeux de référence) */
  why?: string;
  /** jeux de référence proches (Destinies, Aeon's End, Gloomhaven…) */
  similarTo?: string[];
  /** rang donné par Claude : 1 = à surveiller, 2 = bon candidat, 3 = coup de cœur probable (4 = Giga fan : choix utilisateur seulement) */
  fit?: Fit;
  playersMin?: number;
  playersMax?: number;
  durationMin?: number;
  ageMin?: number;
  mode?: PlayMode;
  pledges?: Pledge[];
  shipping?: string;
  /** livraison estimée, ex. « 2027-10 » ou « fin 2027 » */
  delivery?: string;
  /** % financé */
  funded?: number;
  backers?: number;
  /** montant levé, texte libre (« 1,2 M€ ») */
  raised?: string;
  french: FrenchAvailability;
  frenchNote?: string;
  /** markdown : contenu exclusif à la campagne (ce qui ne sera pas en boutique) */
  exclusives?: string;
  sources?: string[];
  bggId?: number;
  theme?: Theme;
  verified?: Verified;
  /** data URL JPEG (CI) */
  image?: string;
  /** champs modifiés lors de la dernière veille (CI) */
  lastChange?: { at: string; fields: string[] };
  addedAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ScanMeta {
  scannedAt?: Timestamp | null;
  /** jeux de référence utilisés pour la recherche */
  criteria?: string[];
  /** plateformes parcourues */
  platforms?: string[];
  note?: string;
  live?: number;
  /** bilan de la dernière veille */
  lastDiff?: { at: string; added: string[]; removed: string[]; favorites: string[]; changed?: Record<string, string[]> };
}

export const META_ID = '_scan';

// ---------------------------------------------------------------- rangs
/** 1 à surveiller · 2 bon candidat · 3 coup de cœur · 4 Giga fan */
export type Fit = 1 | 2 | 3 | 4;
export const GIGA: Fit = 4;
export const FIT_LABEL: Record<Fit, string> = { 4: 'Giga fan', 3: 'Coup de cœur probable', 2: 'Bon candidat', 1: 'À surveiller' };

/** Rangs choisis par la famille : `families/{fid}/cfRanks/{campaignId}` { fit, note? } — remplacent celui de Claude.
 *  `note` : pourquoi ce rang (« fan de l'univers Diablo + coop ») → critère pour les veilles suivantes */
export interface Rank {
  fit: Fit;
  note?: string;
}
export type Ranks = Record<string, Rank>;

export function useCfRanks(fid: string) {
  const [ranks, setRanks] = useState<Ranks>({});
  useEffect(
    () =>
      onSnapshot(
        collection(db, 'families', fid, 'cfRanks'),
        (snap) => setRanks(Object.fromEntries(snap.docs.map((d) => [d.id, { fit: d.data().fit as Fit, note: d.data().note as string | undefined }]))),
        () => setRanks({}),
      ),
    [fid],
  );
  return ranks;
}

const rankDoc = (fid: string, id: string) => doc(db, 'families', fid, 'cfRanks', id);

/** fit = null : retour au rang de Claude (la note est effacée) */
export function setCfRank(fid: string, c: Pick<Campaign, 'id' | 'name'>, fit: Fit | null) {
  return fit == null ? deleteDoc(rankDoc(fid, c.id)) : setDoc(rankDoc(fid, c.id), { fit, name: c.name, updatedAt: serverTimestamp() }, { merge: true });
}

export const setCfNote = (fid: string, id: string, note: string) =>
  setDoc(rankDoc(fid, id), { note: note.trim() ? note.trim().slice(0, 500) : deleteField(), updatedAt: serverTimestamp() }, { merge: true });

/** Rang effectif : celui de la famille, sinon celui de Claude */
export const fitOf = (c: Pick<Campaign, 'id' | 'fit'>, ranks: Ranks): Fit | undefined => ranks[c.id]?.fit ?? c.fit;

export const PLATFORM_LABEL: Record<Platform, string> = {
  kickstarter: 'Kickstarter',
  gamefound: 'Gamefound',
  ulule: 'Ulule',
  backerkit: 'BackerKit',
  kisskiss: 'KissKissBankBank',
  autre: 'Autre',
};

export const PLATFORM_STYLE: Record<Platform, string> = {
  kickstarter: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  gamefound: 'bg-orange-500/15 text-orange-700 dark:text-orange-300',
  ulule: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
  backerkit: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  kisskiss: 'bg-teal-500/15 text-teal-700 dark:text-teal-300',
  autre: 'bg-slate-500/10 text-slate-600 dark:text-slate-300',
};

export const STATUS_TABS: { key: CampaignStatus; label: string }[] = [
  { key: 'live', label: 'En cours' },
  { key: 'upcoming', label: 'À venir' },
  { key: 'late', label: 'Late pledge' },
  { key: 'ended', label: 'Terminées' },
];

export const FRENCH: Record<FrenchAvailability, { label: string; cls: string }> = {
  yes: { label: 'VF dans la campagne', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  later: { label: 'VF annoncée', cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300' },
  unknown: { label: 'VF incertaine', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  no: { label: 'VO uniquement', cls: 'bg-red-500/10 text-red-700 dark:text-red-300' },
};

const DAY = 86_400_000;

const parseDay = (s?: string) => {
  if (!s) return null;
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T23:59:59` : s);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** Jours restants avant la fin (arrondi supérieur) ; null si inconnu */
export function daysLeft(c: Pick<Campaign, 'endsAt'>, now = Date.now()) {
  const d = parseDay(c.endsAt);
  return d ? Math.ceil((d.getTime() - now) / DAY) : null;
}

/** Statut effectif : une campagne « live » dont la date de fin est passée est considérée terminée */
export function effectiveStatus(c: Campaign, now = Date.now()): CampaignStatus {
  if (c.status === 'live') {
    const left = daysLeft(c, now);
    if (left != null && left < 0) return 'ended';
  }
  if (c.status === 'upcoming') {
    const start = parseDay(c.startsAt);
    if (start && start.getTime() < now && c.endsAt && (daysLeft(c, now) ?? 0) >= 0) return 'live';
  }
  return c.status;
}

export function countdown(c: Campaign, now = Date.now()): { text: string; urgent: boolean } | null {
  const st = effectiveStatus(c, now);
  if (st === 'upcoming') {
    const d = parseDay(c.startsAt);
    if (!d) return { text: 'Bientôt', urgent: false };
    const n = Math.ceil((d.getTime() - now) / DAY);
    return { text: n <= 0 ? 'Lancement imminent' : `Lancement dans ${n} j`, urgent: false };
  }
  if (st !== 'live') return null;
  const n = daysLeft(c, now);
  if (n == null) return { text: 'En cours', urgent: false };
  if (n <= 0) return { text: 'Dernier jour !', urgent: true };
  return { text: `${n} jour${n > 1 ? 's' : ''} restant${n > 1 ? 's' : ''}`, urgent: n <= 3 };
}

/** « il y a 3 h » */
export function ago(iso?: string | number | Date | null, now = Date.now()) {
  if (iso == null) return '';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const min = Math.round((now - t) / 60_000);
  if (min < 1) return 'à l’instant';
  if (min < 60) return `il y a ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `il y a ${h} h`;
  const d = Math.round(h / 24);
  return `il y a ${d} j`;
}

export const formatDayFr = (s?: string) => {
  const d = parseDay(s);
  if (!d) return '';
  const day = d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  return s && !/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${day} à ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : day;
};

export function formatMoney(n: number, currency = 'EUR') {
  try {
    return new Intl.NumberFormat('fr-FR', { style: 'currency', currency, maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);
  } catch {
    return `${n} ${currency}`;
  }
}

/** Pledge le moins cher (prix d'entrée pour avoir le jeu) */
export const cheapestPledge = (c: Campaign) =>
  [...(c.pledges ?? [])].filter((p) => p.price > 0).sort((a, b) => a.price - b.price)[0];

const LS_HIDDEN = 'ludo.cf.hidden';
const LS_SEEN = 'ludo.cf.seen';

export const loadHidden = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(LS_HIDDEN) ?? '[]');
  } catch {
    return [];
  }
};
export const saveHidden = (ids: string[]) => {
  try {
    localStorage.setItem(LS_HIDDEN, JSON.stringify(ids));
  } catch {
    /* stockage indisponible */
  }
};

/** Dernière visite de la page (ms) — sert au badge « nouveau » */
export const loadSeen = () => Number(localStorage.getItem(LS_SEEN) ?? 0) || 0;
export const markSeen = () => {
  try {
    localStorage.setItem(LS_SEEN, String(Date.now()));
  } catch {
    /* stockage indisponible */
  }
};

/** Liste complète (avec images) : uniquement sur la page dédiée */
export function useCampaigns() {
  const [state, setState] = useState<{ campaigns: Campaign[]; meta: ScanMeta | null; loading: boolean; error: string | null }>({
    campaigns: [],
    meta: null,
    loading: true,
    error: null,
  });
  useEffect(
    () =>
      onSnapshot(
        collection(db, 'crowdfunding'),
        (snap) => {
          const meta = snap.docs.find((d) => d.id === META_ID);
          setState({
            loading: false,
            error: null,
            meta: meta ? (meta.data() as ScanMeta) : null,
            campaigns: snap.docs.filter((d) => d.id !== META_ID).map((d) => ({ ...(d.data() as Omit<Campaign, 'id'>), id: d.id })),
          });
        },
        (err) => setState((s) => ({ ...s, loading: false, error: err.message })),
      ),
    [],
  );
  return state;
}

/** Méta du dernier scan seulement (document léger) : badge du menu */
export function useScanMeta() {
  const [meta, setMeta] = useState<ScanMeta | null>(null);
  useEffect(
    () =>
      onSnapshot(
        doc(db, 'crowdfunding', META_ID),
        (s) => setMeta(s.exists() ? (s.data() as ScanMeta) : null),
        () => setMeta(null),
      ),
    [],
  );
  return meta;
}

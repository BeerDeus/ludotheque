import type { Timestamp } from 'firebase/firestore';

/** pledged = soutenu en crowdfunding, en attente de livraison ; nearby = possédé par un proche (cf. heldBy) */
export type Status = 'owned' | 'nearby' | 'pledged' | 'wishlist' | 'watch';
export type Priority = 1 | 2 | 3;

export const STATUSES: Status[] = ['owned', 'nearby', 'pledged', 'wishlist', 'watch'];

/** « Jouable » : à la maison ou chez un proche (pas une envie) */
export const isPlayable = (s: Status) => s === 'owned' || s === 'nearby';

/** « Possédé par X » (statut nearby) */
export const heldByLabel = (g: { heldBy?: string }) => `Possédé par ${g.heldBy?.trim() || 'un proche'}`;

export const STATUS_LABEL: Record<Status, string> = {
  owned: 'Possédé',
  nearby: 'Chez un proche',
  pledged: 'Pledgé',
  wishlist: 'Wishlist',
  watch: 'À surveiller',
};

export const STATUS_LABEL_PLURAL: Record<Status, string> = {
  owned: 'Possédés',
  nearby: 'Chez des proches',
  pledged: 'Pledgés',
  wishlist: 'Wishlist',
  watch: 'À surveiller',
};

export const PRIORITY_LABEL: Record<Priority, string> = {
  1: 'Haute',
  2: 'Moyenne',
  3: 'Basse',
};

export type ExpansionKind = 'standalone' | 'expansion';

export type Level = 'ambiance' | 'familial' | 'initie' | 'expert';
export const LEVELS: Level[] = ['ambiance', 'familial', 'initie', 'expert'];
export const LEVEL_LABEL: Record<Level, string> = { ambiance: 'Ambiance', familial: 'Familial', initie: 'Initié', expert: 'Expert' };

export type PlayMode = 'coop' | 'competitif' | 'equipe' | 'solo';
export const MODES: PlayMode[] = ['coop', 'competitif', 'equipe', 'solo'];
export const MODE_LABEL: Record<PlayMode, string> = { coop: 'Coopératif', competitif: 'Compétitif', equipe: 'En équipes', solo: 'Solo' };

/** Partie jouée */
export interface Play {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  players?: number;
  winner?: string;
  note?: string;
}

/** Élément d'une gamme : boîte autonome (jouable seule) ou extension */
export interface Expansion {
  id: string;
  name: string;
  owned: boolean;
  /** en wishlist (si non possédée) */
  wanted?: boolean;
  /** défaut : 'expansion' */
  kind?: ExpansionKind;
  /** miniature (data URL ~128 px) ; l'image en grand est dans games/{gid}/images/{id} */
  thumb?: string;
  bggId?: number;
  notes?: string;
}

export interface BggRef {
  bggId: number;
  name: string;
}

/** Suivi d'un pledge (statut « pledged ») */
export interface PledgeInfo {
  /** Kickstarter, Gamefound… */
  platform?: string;
  amount?: number;
  /** défaut EUR */
  currency?: string;
  /** YYYY-MM-DD */
  pledgedAt?: string;
  /** livraison estimée : « 2027-12 », « fin 2027 »… */
  delivery?: string;
  /** date de verrouillage des adresses (YYYY-MM-DD) */
  addressLock?: string;
  /** adresse à jour dans le pledge manager ; false = à refaire (ex. déménagement) */
  addressOk?: boolean;
  /** lien du pledge manager / de la page « mon pledge » */
  managerUrl?: string;
  /** frais de port payés (même devise que amount) */
  shipping?: number;
  /** date de réception (YYYY-MM-DD), posée par « Reçu ! » */
  receivedAt?: string;
}

/** Champs saisis par l'utilisateur */
export interface GameBase {
  name: string;
  status: Status;
  playersMin: number;
  playersMax: number;
  durationMin: number;
  ageMin?: number;
  priceBought?: number;
  priceTarget?: number;
  shop?: string;
  url?: string;
  priority: Priority;
  /** Note personnelle 1–5 étoiles */
  myRating?: number;
  /** Niveau (sinon déduit de la complexité) */
  level?: Level;
  mode?: PlayMode;
  plays?: Play[];
  /** Prêté à… */
  loanedTo?: string;
  /** Possédé par… (statut nearby) : « Belle-famille », « Parents »… */
  heldBy?: string;
  notes: string;
  tags: string[];
  /** Matériel manquant / abîmé (markdown) */
  missingParts?: string;
  expansions?: Expansion[];
  pledge?: PledgeInfo;
  /** veille promos : URLs boutique marquées « pas le bon produit » */
  dealsIgnore?: string[];
  createdAt?: Timestamp | null;
}

/** Offre relevée par la veille promos (CI, scripts/deals.mjs) */
export interface DealOffer {
  shop: 'philibert' | 'bcd' | 'ludum' | 'espritjeu';
  title: string;
  url: string;
  price: number;
  /** prix barré affiché par la boutique */
  regular?: number;
  /** absent = inconnu (Philibert : stock chargé en JavaScript) */
  inStock?: boolean;
  /** promo : prix barré (shop) ou baisse ≥ 5 % depuis le relevé précédent (drop) */
  promo?: { from: number; pct: number; kind: 'shop' | 'drop' };
  /** ISO : début de la promo */
  promoSince?: string;
}

/** Champs remplis par Claude (scripts/games.mjs update) */
export interface GameEnriched {
  bggId?: number;
  coverUrl?: string;
  thumbUrl?: string;
  /** Image choisie par l'utilisateur (photo ou URL) : l'autofill BGG ne la remplace pas */
  customCover?: boolean;
  yearPublished?: number;
  bggRating?: number;
  /** Extensions connues sur BGG (suggestions) */
  bggExpansions?: BggRef[];
  autofilledAt?: Timestamp | null;
  autofillNote?: string;
  complexity?: number;
  rulesSummary?: string;
  setup?: string;
  turnStructure?: string;
  endCondition?: string;
  tips?: string;
  variants?: string;
  sources?: string[];
  /** veille promos (CI, une fois par jour) : offres Philibert / BCD Jeux / Ludum / Espritjeu */
  deals?: { at: string; offers: DealOffer[] };
  enrichedAt?: Timestamp | null;
  enrichedBy?: string;
}

export interface Game extends GameBase, GameEnriched {
  id: string;
}

export const ENRICHED_SECTIONS = [
  { key: 'rulesSummary', label: 'Résumé des règles' },
  { key: 'setup', label: 'Mise en place' },
  { key: 'turnStructure', label: "Déroulé d'un tour" },
  { key: 'endCondition', label: 'Fin de partie' },
  { key: 'tips', label: 'Conseils' },
  { key: 'variants', label: 'Variantes' },
] as const satisfies ReadonlyArray<{ key: keyof GameEnriched; label: string }>;

export type EnrichedSectionKey = (typeof ENRICHED_SECTIONS)[number]['key'];

export interface Family {
  id: string;
  name: string;
  ownerUid: string;
  inviteCode: string;
}

export interface Member {
  uid: string;
  role: 'owner' | 'member';
  email?: string;
  displayName?: string;
}

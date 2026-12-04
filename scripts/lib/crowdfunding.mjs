// Veille crowdfunding : validation du fichier crowdfunding/campaigns.json + image de campagne.
import sharp from 'sharp';
import { bytesFromPages } from './covers.mjs';

export const CF_META_ID = '_scan';

const PLATFORMS = ['kickstarter', 'gamefound', 'ulule', 'backerkit', 'kisskiss', 'autre'];
const STATUSES = ['live', 'upcoming', 'late', 'ended'];
const FRENCH = ['yes', 'later', 'unknown', 'no'];
const MODES = ['coop', 'competitif', 'equipe', 'solo'];
const FIELDS = new Set([
  'id', 'name', 'platform', 'url', 'publisher', 'status', 'startsAt', 'endsAt', 'summary', 'why', 'similarTo', 'fit',
  'playersMin', 'playersMax', 'durationMin', 'ageMin', 'mode', 'pledges', 'shipping', 'delivery', 'funded', 'backers',
  'raised', 'french', 'frenchNote', 'exclusives', 'sources', 'imagePages', 'bggId',
]);
const DATE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:\d{2})?)?$/;

/** Liste des erreurs (vide si OK) */
export function validateCampaign(c) {
  const e = [];
  if (!c || typeof c !== 'object') return ['pas un objet'];
  for (const k of Object.keys(c)) if (!FIELDS.has(k)) e.push(`champ inconnu « ${k} »`);
  if (typeof c.id !== 'string' || !/^[a-z0-9][a-z0-9-]{1,80}$/.test(c.id) || c.id === CF_META_ID) e.push('id = slug [a-z0-9-]');
  for (const k of ['name', 'url', 'summary']) if (typeof c[k] !== 'string' || !c[k].trim()) e.push(`${k} requis`);
  if (c.url && !/^https:\/\//.test(c.url)) e.push('url doit commencer par https://');
  if (!PLATFORMS.includes(c.platform)) e.push(`platform ∈ ${PLATFORMS.join('|')}`);
  if (!STATUSES.includes(c.status)) e.push(`status ∈ ${STATUSES.join('|')}`);
  if (!FRENCH.includes(c.french)) e.push(`french ∈ ${FRENCH.join('|')}`);
  if (c.mode != null && !MODES.includes(c.mode)) e.push(`mode ∈ ${MODES.join('|')}`);
  if (c.fit != null && ![1, 2, 3].includes(c.fit)) e.push('fit ∈ 1|2|3');
  for (const k of ['startsAt', 'endsAt']) if (c[k] != null && !DATE.test(c[k])) e.push(`${k} : YYYY-MM-DD`);
  if (c.status === 'live' && !c.endsAt) e.push('endsAt requis pour une campagne live');
  for (const k of ['playersMin', 'playersMax', 'durationMin', 'ageMin', 'funded', 'backers', 'bggId'])
    if (c[k] != null && (typeof c[k] !== 'number' || c[k] < 0)) e.push(`${k} : nombre ≥ 0`);
  if (c.pledges != null) {
    if (!Array.isArray(c.pledges)) e.push('pledges : tableau');
    else c.pledges.forEach((p, i) => {
      if (typeof p?.name !== 'string' || typeof p?.price !== 'number') e.push(`pledges[${i}] : { name, price, currency?, note? }`);
      if (p?.currency != null && !/^[A-Z]{3}$/.test(p.currency)) e.push(`pledges[${i}].currency : code ISO (EUR, USD…)`);
    });
  }
  for (const k of ['similarTo', 'sources', 'imagePages'])
    if (c[k] != null && (!Array.isArray(c[k]) || c[k].some((x) => typeof x !== 'string'))) e.push(`${k} : tableau de chaînes`);
  return e;
}

/** Image 16:9 (bannière de campagne) en JPEG compact → { image, imageSource } */
export async function campaignImage(pages, log = console.log) {
  const hit = await bytesFromPages(pages, log);
  if (!hit) return null;
  const base = sharp(hit.bytes, { failOn: 'none' }).rotate().flatten({ background: '#ffffff' }).resize(640, 360, { fit: 'cover', position: 'attention' });
  for (const quality of [72, 62, 52, 42]) {
    const buf = await base.clone().jpeg({ quality, mozjpeg: true }).toBuffer();
    if (buf.length <= 70_000 || quality === 42) return { image: `data:image/jpeg;base64,${buf.toString('base64')}`, imageSource: hit.source };
  }
  return null;
}

/** Statut affiché : la donnée live (plateforme) prime sur la saisie éditoriale */
export function deriveStatus(status, live) {
  if (!live?.state) return status;
  if (live.state === 'live' || live.state === 'upcoming') return live.state;
  return status === 'late' ? 'late' : 'ended';
}

/**
 * Fusionne la fiche éditoriale (campaigns.json) avec les données vérifiées.
 * live = données plateforme (Gamefound / Kickstarter) ; bgg = détails BGG (joueurs, langues…).
 * Les textes (résumé, pledges, exclusivités) restent éditoriaux ; les faits mesurables viennent des sources.
 */
export function mergeVerified(c, { live, bgg } = {}) {
  const out = { ...c, status: deriveStatus(c.status, live) };
  if (live) {
    if (live.startsAt) out.startsAt = live.startsAt;
    if (live.endsAt) out.endsAt = live.endsAt;
    if (live.backers != null) out.backers = live.backers;
    if (live.percent != null) out.funded = live.percent;
    // devise absente (widget d'une campagne terminée) : celle des pledges, qui est celle du projet
    const currency = live.currency ?? c.pledges?.find((p) => p.currency)?.currency;
    if (live.raised != null && currency) {
      out.raised = new Intl.NumberFormat('fr-FR', { style: 'currency', currency, maximumFractionDigits: 0 }).format(live.raised);
    }
  }
  if (bgg) {
    for (const k of ['playersMin', 'playersMax', 'durationMin', 'ageMin']) if (out[k] == null && bgg[k] != null) out[k] = bgg[k];
    if (bgg.frenchVersions?.length && out.french === 'unknown') out.french = 'later';
  }
  return out;
}

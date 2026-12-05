// Veille crowdfunding : validation du fichier crowdfunding/campaigns.json + image de campagne.
import sharp from 'sharp';
import { bytesFromPages } from './covers.mjs';

export const CF_META_ID = '_scan';

const PLATFORMS = ['kickstarter', 'gamefound', 'ulule', 'backerkit', 'kisskiss', 'autre'];
const STATUSES = ['live', 'upcoming', 'late', 'ended'];
const FRENCH = ['yes', 'later', 'unknown', 'no'];
const MODES = ['coop', 'competitif', 'equipe', 'solo'];
export const THEMES = ['medieval', 'fantasy', 'pirate', 'antique', 'historique', 'western', 'horreur', 'contemporain', 'futuriste'];
const FIELDS = new Set([
  'id', 'name', 'platform', 'url', 'publisher', 'status', 'startsAt', 'endsAt', 'summary', 'why', 'similarTo', 'fit',
  'playersMin', 'playersMax', 'durationMin', 'ageMin', 'mode', 'pledges', 'shipping', 'delivery', 'funded', 'backers',
  'raised', 'french', 'frenchNote', 'exclusives', 'sources', 'imagePages', 'bggId', 'verified', 'theme',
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
  if (c.verified != null) {
    const v = c.verified;
    if (typeof v !== 'object' || !/^\d{4}-\d{2}-\d{2}$/.test(v.at ?? '') || !Array.isArray(v.checks) || !v.checks.length)
      e.push('verified : { at: "YYYY-MM-DD", checks: ["…"], unverified?: ["…"] }');
  }
  if (c.theme != null && !THEMES.includes(c.theme)) e.push(`theme ∈ ${THEMES.join('|')}`);
  for (const k of ['similarTo', 'sources', 'imagePages'])
    if (c[k] != null && (!Array.isArray(c[k]) || c[k].some((x) => typeof x !== 'string'))) e.push(`${k} : tableau de chaînes`);
  return e;
}

/** Image 16:9 en JPEG compact → { image, imageSource }.
 *  Bannière (≥ 1,4:1) : recadrée. Boîte / visuel carré : affiché entier sur un fond flouté de lui-même. */
export async function campaignImage(pages, log = console.log) {
  const hit = await bytesFromPages(pages, log);
  if (!hit) return null;
  const W = 640;
  const H = 360;
  const src = sharp(hit.bytes, { failOn: 'none' }).rotate().flatten({ background: '#ffffff' });
  const { width = W, height = H } = await src.clone().metadata();
  let base;
  if (width / height >= 1.4) {
    base = src.clone().resize(W, H, { fit: 'cover', position: 'attention' });
  } else {
    const bg = await src.clone().resize(W, H, { fit: 'cover' }).blur(18).modulate({ brightness: 0.7 }).toBuffer();
    const fg = await src.clone().resize(W, H, { fit: 'inside' }).toBuffer();
    base = sharp(bg).composite([{ input: fg, gravity: 'center' }]);
  }
  const raw = await base.png().toBuffer();
  for (const quality of [72, 62, 52, 42]) {
    const buf = await sharp(raw).jpeg({ quality, mozjpeg: true }).toBuffer();
    if (buf.length <= 70_000 || quality === 42) return { image: `data:image/jpeg;base64,${buf.toString('base64')}`, imageSource: hit.source };
  }
  return null;
}


// champs suivis entre deux veilles → libellés affichés (« Mis à jour : pledges, VF ») et notifiés aux Giga fan
const TRACKED = [
  [['startsAt'], 'date de lancement'],
  [['endsAt'], 'date de fin'],
  [['status'], 'statut'],
  [['pledges', 'shipping'], 'pledges'],
  [['french', 'frenchNote'], 'VF'],
  [['exclusives'], 'exclusivités'],
  [['delivery'], 'livraison'],
  [['playersMin', 'playersMax', 'durationMin', 'ageMin', 'mode'], 'infos de jeu'],
  [['summary', 'why'], 'description'],
];
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Libellés des champs qui diffèrent entre la fiche en base et la nouvelle (chiffres de financement ignorés) */
export function changedFields(prev, next) {
  return TRACKED.filter(([keys]) => keys.some((k) => !same(prev[k], next[k]))).map(([, label]) => label);
}

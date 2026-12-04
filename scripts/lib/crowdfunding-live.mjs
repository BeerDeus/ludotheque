// Données « live » des campagnes, depuis les sources officielles / publiques :
// - Gamefound : API publique documentée (https://help.gamefound.com/article/425-gamefound-public-api), sans auth
// - Kickstarter : compteurs publics stats.json + widget d'intégration officiel (widget/card.html)
// - BGG : API XML (token BGG_API_TOKEN) → joueurs, durée, âge, poids, versions et langues (détection VF)
// Volume minime (1–2 requêtes par campagne, toutes les 6 h) ; aucune donnée personnelle envoyée.
import { XMLParser } from 'fast-xml-parser';
import { decodeEntities, parseThing } from './bgg.mjs';

const UA = 'Mozilla/5.0 (compatible; LudothequeBot/1.0)';
const GF_API = 'https://gamefound.com/api/public';

async function get(url, accept = 'application/json') {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: accept }, redirect: 'follow', signal: AbortSignal.timeout(20_000) });
  return res;
}

/** URL de campagne → { platform, creator, slug } (null si non reconnue) */
export function parseCampaignUrl(url) {
  try {
    const u = new URL(url);
    const parts = u.pathname.split('/').filter(Boolean);
    const i = parts.indexOf('projects');
    if (i < 0 || parts.length < i + 3) return null;
    const [creator, slug] = [parts[i + 1], parts[i + 2]];
    if (/(^|\.)gamefound\.com$/.test(u.hostname)) return { platform: 'gamefound', creator, slug };
    if (/(^|\.)kickstarter\.com$/.test(u.hostname)) return { platform: 'kickstarter', creator, slug };
  } catch {
    /* URL invalide */
  }
  return null;
}

const round = (n, d = 0) => (Number.isFinite(n) ? Math.round(n * 10 ** d) / 10 ** d : undefined);
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''));

// ---------------- Gamefound ----------------

/** Projet Gamefound (phases campagne / late pledge / pledge manager) ; null si inconnu ou pas encore lancé */
export async function gamefoundProject(urlName) {
  const res = await get(`${GF_API}/projects/getCrowdfundingProject?urlName=${encodeURIComponent(urlName)}`);
  if (res.status === 400) return null;
  if (!res.ok) throw new Error(`Gamefound HTTP ${res.status}`);
  return res.json();
}

export async function gamefoundList(kind /* 'Active' | 'Upcoming' */) {
  const res = await get(`${GF_API}/projects/get${kind}CrowdfundingProjects`);
  if (!res.ok) throw new Error(`Gamefound ${kind} HTTP ${res.status}`);
  return res.json();
}

export function liveFromGamefound(p, now = Date.now()) {
  const end = p.campaignEndDate ? Date.parse(p.campaignEndDate) : NaN;
  const start = p.campaignStartDate ? Date.parse(p.campaignStartDate) : NaN;
  const state = Number.isFinite(start) && start > now ? 'upcoming' : Number.isFinite(end) && end < now ? 'ended' : 'live';
  return clean({
    source: 'gamefound',
    state,
    startsAt: p.campaignStartDate,
    endsAt: p.campaignEndDate,
    backers: p.backerCount,
    raised: round(p.fundsGathered),
    goal: round(p.campaignGoal),
    currency: p.currencyShortName,
    percent: p.campaignGoal ? round((p.fundsGathered / p.campaignGoal) * 100) : undefined,
    followers: p.followerCount,
    title: p.projectName,
    blurb: p.shortDescription,
    imageUrl: p.projectImageUrl,
  });
}

export function liveFromGamefoundUpcoming(p) {
  return clean({
    source: 'gamefound',
    state: 'upcoming',
    startsAt: p.campaignStartDate ?? undefined,
    followers: p.followerCount,
    title: p.projectName,
    blurb: p.shortDescription,
    imageUrl: p.projectImageUrl,
  });
}

// ---------------- Kickstarter ----------------

const KS_CURRENCY = [
  ['CA$', 'CAD'], ['AU$', 'AUD'], ['NZ$', 'NZD'], ['HK$', 'HKD'], ['MX$', 'MXN'], ['S$', 'SGD'],
  ['US$', 'USD'], ['$', 'USD'], ['£', 'GBP'], ['€', 'EUR'], ['¥', 'JPY'], ['CHF', 'CHF'],
  ['kr', 'SEK'], ['zł', 'PLN'],
];

/** Widget d'intégration Kickstarter → titre, accroche, image, fin, montant, devise, % */
export function parseKickstarterWidget(html) {
  const text = decodeEntities(
    html
      .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, '\n'),
  )
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  const endsAt = html.match(/data-end-time="([^"]+)"/)?.[1];
  const img = html.match(/<img[^>]+src="(https:\/\/i\.kickstarter\.com\/[^"]+)"/)?.[1];
  const title = decodeEntities(html.match(/<title>([^<]+)<\/title>/)?.[1]?.trim() ?? '');
  const pctIdx = text.findIndex((t) => /^\d[\d,.]*%$/.test(t));
  const percent = pctIdx >= 0 ? Number(text[pctIdx].replace(/[,%]/g, '')) : undefined;
  const pledgedIdx = text.findIndex((t) => t.toLowerCase() === 'pledged');
  let currency;
  let raised;
  if (pledgedIdx > 0) {
    const raw = text[pledgedIdx - 1];
    const sym = KS_CURRENCY.find(([s]) => raw.startsWith(s) || raw.endsWith(s));
    currency = sym?.[1];
    const n = Number(raw.replace(/[^\d.]/g, ''));
    raised = Number.isFinite(n) && n > 0 ? n : undefined;
  }
  return clean({ title, endsAt, imageUrl: img?.replace(/&amp;/g, '&'), percent, currency, raised });
}

/** Kickstarter : stats.json (état, contributeurs, montant) + widget (fin, devise, %, image). null si page absente (prélancement) */
export async function kickstarterProject(creator, slug, now = Date.now()) {
  const base = `https://www.kickstarter.com/projects/${creator}/${slug}`;
  const res = await get(`${base}/stats.json?v=1`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Kickstarter HTTP ${res.status}`);
  const { project: s } = await res.json();
  let w = {};
  try {
    const wr = await get(`${base}/widget/card.html?v=2`, 'text/html');
    if (wr.ok) w = parseKickstarterWidget(await wr.text());
  } catch {
    /* widget facultatif */
  }
  const end = w.endsAt ? Date.parse(w.endsAt) : NaN;
  const state =
    s.state === 'live' ? (Number.isFinite(end) && end < now ? 'ended' : 'live') : ['submitted', 'started'].includes(s.state) ? 'upcoming' : 'ended';
  const raised = Number(s.pledged);
  return clean({
    source: 'kickstarter',
    state,
    ksState: s.state,
    endsAt: w.endsAt,
    backers: s.backers_count,
    raised: Number.isFinite(raised) ? round(raised) : w.raised,
    currency: w.currency,
    percent: w.percent,
    title: w.title,
    imageUrl: w.imageUrl,
  });
}

// ---------------- BGG : versions / langues ----------------

const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  attributeValueProcessor: (_, v) => decodeEntities(v),
  isArray: (n) => ['item', 'name', 'link'].includes(n),
});

/** Versions BGG d'un jeu (item XML déjà parsé ou texte XML) → [{ name, languages[], publishers[], year }] */
export function parseVersions(itemOrXml) {
  const item = typeof itemOrXml === 'string' ? xml.parse(itemOrXml).items?.item?.[0] : itemOrXml;
  const versions = item?.versions?.item ?? [];
  return versions.map((v) => ({
    name: v.name?.find((n) => n.type === 'primary')?.value ?? v.name?.[0]?.value ?? '',
    languages: (v.link ?? []).filter((l) => l.type === 'language').map((l) => l.value),
    publishers: (v.link ?? []).filter((l) => l.type === 'boardgamepublisher').map((l) => l.value),
    year: Number(v.yearpublished?.value) || undefined,
  }));
}

export const frenchVersions = (versions) => versions.filter((v) => v.languages.includes('French'));

/** Détails BGG + versions pour 1 à 20 ids (token requis) */
export async function bggDetails(ids, token) {
  if (!ids.length) return new Map();
  let res;
  for (let attempt = 0; attempt < 5; attempt++) {
    res = await fetch(`https://boardgamegeek.com/xmlapi2/thing?id=${ids.join(',')}&stats=1&versions=1`, {
      headers: { Authorization: `Bearer ${token}`, 'User-Agent': 'ludotheque-crowdfunding' },
      signal: AbortSignal.timeout(30_000),
    });
    if (res.status !== 202 && res.status !== 429 && res.status < 500) break;
    await new Promise((r) => setTimeout(r, 5000 * (attempt + 1)));
  }
  if (!res.ok) throw new Error(`BGG HTTP ${res.status}`);
  const items = xml.parse(await res.text()).items?.item ?? [];
  return new Map(
    items.map((it) => {
      const d = parseThing(it);
      const versions = parseVersions(it);
      const fr = frenchVersions(versions);
      return [
        Number(it.id),
        clean({
          bggId: Number(it.id),
          name: d.name,
          imageUrl: d.image,
          playersMin: d.minPlayers,
          playersMax: d.maxPlayers,
          durationMin: d.playingTime,
          ageMin: d.minAge,
          complexity: d.complexity,
          rating: d.rating,
          usersRated: d.usersRated,
          languages: [...new Set(versions.flatMap((v) => v.languages))].sort(),
          frenchVersions: fr.map((v) => clean({ name: v.name, publisher: v.publishers.join(', '), year: v.year })),
        }),
      ];
    }),
  );
}

// ---------------- Radar (découverte automatique Gamefound) ----------------

const WANT = [
  [/\bco-?op(erative)?\b/i, 'coop'],
  [/\bcampaign\b/i, 'campagne'],
  [/dungeon|crawler/i, 'dungeon crawler'],
  [/\blegacy\b/i, 'legacy'],
  [/deck-?build/i, 'deckbuilding'],
  [/narrative|story[- ]driven|storytelling/i, 'narratif'],
  [/\badventure\b/i, 'aventure'],
  [/companion app|app-driven|app driven/i, 'appli'],
  [/\bboss(es)?\b/i, 'boss'],
  [/\bsolo\b/i, 'solo'],
  [/explor/i, 'exploration'],
];
const AVOID = /\bstl\b|3d[- ]?print|miniatures? (pack|line)|terrain|sleeve|playmat|insert|organi[sz]er|dice (tray|set)|\brpg\b|\b5e\b|ttrpg|role-?playing|novel|comic|wargame|party game|trivia/i;
// Thèmes : médiéval / fantasy en priorité, pirates à la limite ; pas d'époque actuelle ni de futuriste (préférence utilisateur)
const THEME_OFF = /sci-?fi|science fiction|space|galax|star(ship|s)?\b|cyber|futur|\bmechs?\b|robot|alien|android|dystop|post-apocalyp|modern|contemporary|present[- ]day|city of today|zombie|spy|corporate|hacker|net-?crawl/i;
const THEME_ON = [
  [/medieval|middle ages|knight|castle|kingdom|feudal|crusade|viking/i, 'médiéval/fantasy'],
  [/fantasy|dragon|wizard|mage|sorcer|elf|elves|dwarf|orc|goblin|undead|necromanc|dungeon|sword/i, 'médiéval/fantasy'],
  [/pirate|buccaneer|corsair|high seas/i, 'pirates'],
];

/** Mots-clés trouvés (vide = pas pertinent ou thème écarté) */
export function radarMatch(name = '', blurb = '') {
  const t = `${name} ${blurb}`;
  if (AVOID.test(t) || THEME_OFF.test(t)) return [];
  const tags = WANT.filter(([re]) => re.test(t)).map(([, k]) => k);
  if (!tags.length) return [];
  return [...new Set([...THEME_ON.filter(([re]) => re.test(t)).map(([, k]) => k), ...tags])];
}

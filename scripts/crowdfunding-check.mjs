#!/usr/bin/env node
// Outil de VÉRIFICATION pour Claude pendant la veille crowdfunding (n'écrit rien : Claude lit, compare, décide).
// Sans Firestore. Sources officielles / publiques : API Gamefound, stats.json + widget Kickstarter, API XML BGG.
//
//   node scripts/crowdfunding-check.mjs                 compare crowdfunding/campaigns.json aux plateformes
//   node scripts/crowdfunding-check.mjs --radar         + campagnes Gamefound actives/à venir pertinentes (thème filtré)
//   node scripts/crowdfunding-check.mjs --bgg           + BGG : joueurs, poids, versions/langues (BGG_API_TOKEN requis :
//                                                        en CI via le workflow « Crowdfunding », mode check)
//   node scripts/crowdfunding-check.mjs --url <url>     une campagne quelconque (Gamefound / Kickstarter)
//   node scripts/crowdfunding-check.mjs --bgg-search "<nom>"  candidats BGG pour un nom (token requis)
//   node scripts/crowdfunding-check.mjs --bgg-names "A|B"   candidats BGG pour plusieurs noms (token requis)
//   node scripts/crowdfunding-check.mjs --bgg-ids 1,2       détails + versions/langues BGG (token requis)
//   --json                                               sortie JSON brute
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findGame } from './lib/bgg.mjs';
import { bggDetails, gamefoundList, gamefoundProject, kickstarterProject, liveFromGamefound, liveFromGamefoundUpcoming, parseCampaignUrl, radarMatch } from './lib/crowdfunding-live.mjs';

const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const arg = (f) => (argv.includes(f) ? argv[argv.indexOf(f) + 1] : undefined);
const json = has('--json');
const token = process.env.BGG_API_TOKEN;
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const now = Date.now();

async function liveOf(url) {
  const ref = parseCampaignUrl(url);
  if (!ref) return { error: 'URL non reconnue (ni Gamefound ni Kickstarter)' };
  try {
    if (ref.platform === 'gamefound') {
      const p = await gamefoundProject(ref.slug);
      if (p) return liveFromGamefound(p, now);
      try {
        const up = (await gamefoundList('Upcoming')).find((x) => x.projectUrlName === ref.slug);
        if (up) return liveFromGamefoundUpcoming(up);
      } catch {
        /* liste « à venir » parfois refusée */
      }
      return { error: 'Gamefound : projet non publié (prélancement) ou urlName inconnu' };
    }
    const k = await kickstarterProject(ref.creator, ref.slug, now);
    return k ?? { error: 'Kickstarter : page absente (prélancement non public ou slug faux)' };
  } catch (e) {
    return { error: e.message };
  }
}

const fmt = (l) =>
  l.error
    ? `⚠ ${l.error}`
    : [
        `${l.source} ${l.state}${l.ksState ? ` (${l.ksState})` : ''}`,
        l.startsAt && `début ${l.startsAt}`,
        l.endsAt && `fin ${l.endsAt}`,
        l.backers != null && `${l.backers} contributeurs`,
        l.raised != null && `${l.raised} ${l.currency ?? '(devise ?)'}`,
        l.goal != null && `objectif ${l.goal}`,
        l.percent != null && `${l.percent} %`,
        l.followers != null && `${l.followers} abonnés`,
        l.imageUrl && `image ${l.imageUrl}`,
      ]
        .filter(Boolean)
        .join(' · ');

const out = { campaigns: [], radar: [], bgg: {} };

if (arg('--url')) {
  const l = await liveOf(arg('--url'));
  out.campaigns.push({ url: arg('--url'), live: l });
  if (!json) console.log(fmt(l));
} else if (arg('--bgg-names') || arg('--bgg-ids')) {
  if (!token) throw new Error('BGG_API_TOKEN requis');
  for (const n of (arg('--bgg-names') ?? '').split('|').map((x) => x.trim()).filter(Boolean)) {
    try {
      const r = await findGame(n, token);
      const list = r.match ? [r.match] : (r.ambiguous ?? []);
      console.log(`BGG ? « ${n} » → ${list.map((d) => `${d.name} (${d.yearPublished ?? '?'}, ${d.usersRated} votes) #${d.bggId}`).join(' ; ') || 'rien'}`);
    } catch (e) {
      console.log(`BGG ? « ${n} » → ${e.message}`);
    }
  }
  const ids = (arg('--bgg-ids') ?? '').split(',').map(Number).filter(Boolean);
  for (let i = 0; i < ids.length; i += 20)
    for (const [id, d] of await bggDetails(ids.slice(i, i + 20), token))
      console.log(
        `BGG #${id} ${d.name} : ${d.playersMin ?? '?'}–${d.playersMax ?? '?'} j, ${d.durationMin ?? '?'} min, ${d.ageMin ?? '?'}+, poids ${d.complexity ?? '?'}, note ${d.rating ?? '?'} (${d.usersRated ?? 0} votes)\n  langues : ${d.languages?.join(', ') || 'aucune version'}\n  VF : ${d.frenchVersions?.length ? d.frenchVersions.map((v) => `${v.name} — ${v.publisher ?? '?'} ${v.year ?? ''}`).join(' ; ') : 'aucune'}\n  image ${d.imageUrl ?? '-'}`,
      );
} else if (arg('--bgg-search')) {
  if (!token) throw new Error('BGG_API_TOKEN requis');
  const r = await findGame(arg('--bgg-search'), token);
  out.bgg.search = r;
  if (!json) console.log(JSON.stringify(r, null, 2));
} else {
  const feed = JSON.parse(readFileSync(join(root, 'crowdfunding/campaigns.json'), 'utf8'));
  for (const c of feed.campaigns) {
    const l = await liveOf(c.url);
    const diffs = [];
    if (!l.error) {
      if (l.endsAt && c.endsAt && l.endsAt !== c.endsAt) diffs.push(`endsAt fichier ${c.endsAt} ≠ plateforme ${l.endsAt}`);
      if (l.startsAt && c.startsAt && l.startsAt !== c.startsAt) diffs.push(`startsAt fichier ${c.startsAt} ≠ ${l.startsAt}`);
      if (l.state && l.state !== c.status && !(c.status === 'late' && l.state === 'ended')) diffs.push(`status fichier ${c.status} ≠ plateforme ${l.state}`);
      if (l.backers != null && c.backers != null && l.backers !== c.backers) diffs.push(`backers ${c.backers} → ${l.backers}`);
      if (l.percent != null && c.funded != null && l.percent !== c.funded) diffs.push(`funded ${c.funded} → ${l.percent}`);
    }
    out.campaigns.push({ id: c.id, live: l, diffs });
    if (!json) {
      console.log(`\n■ ${c.name} [${c.id}] — fichier : ${c.status}${c.endsAt ? `, fin ${c.endsAt}` : ''}`);
      console.log(`  ${fmt(l)}`);
      for (const d of diffs) console.log(`  ≠ ${d}`);
    }
  }
  if (has('--bgg')) {
    if (!token) console.log('\n(BGG ignoré : BGG_API_TOKEN absent — lancer le workflow « Crowdfunding » en mode check)');
    else {
      for (const c of feed.campaigns.filter((x) => !x.bggId)) {
        try {
          const r = await findGame(c.name.replace(/\s*:\s*.*$/, ''), token);
          const list = r.match ? [r.match] : (r.ambiguous ?? []);
          out.bgg[`search:${c.id}`] = list.map((d) => ({ bggId: d.bggId, name: d.name, year: d.yearPublished }));
          if (!json) console.log(`\nBGG ? ${c.name} → ${list.map((d) => `${d.name} (${d.yearPublished ?? '?'}) #${d.bggId}`).join(' ; ') || 'rien'}`);
        } catch (e) {
          if (!json) console.log(`\nBGG ? ${c.name} → ${e.message}`);
        }
      }
      const ids = [...new Set(feed.campaigns.map((c) => c.bggId).filter(Boolean))];
      for (let i = 0; i < ids.length; i += 20) {
        for (const [id, d] of await bggDetails(ids.slice(i, i + 20), token)) {
          out.bgg[id] = d;
          if (!json)
            console.log(
              `\nBGG #${id} ${d.name} : ${d.playersMin ?? '?'}–${d.playersMax ?? '?'} j, ${d.durationMin ?? '?'} min, ${d.ageMin ?? '?'}+, poids ${d.complexity ?? '?'}, note ${d.rating ?? '?'} (${d.usersRated ?? 0} votes)\n  langues : ${d.languages?.join(', ') || 'aucune version'}\n  VF : ${d.frenchVersions?.length ? d.frenchVersions.map((v) => `${v.name} — ${v.publisher ?? '?'} ${v.year ?? ''}`).join(' ; ') : 'aucune'}\n  image ${d.imageUrl ?? '-'}`,
            );
        }
      }
    }
  }
}

if (has('--radar')) {
  const known = new Set();
  try {
    const feed = JSON.parse(readFileSync(join(root, 'crowdfunding/campaigns.json'), 'utf8'));
    for (const c of feed.campaigns) known.add(parseCampaignUrl(c.url)?.slug);
  } catch {
    /* pas de fichier */
  }
  const lists = [];
  try {
    lists.push(...(await gamefoundList('Active')).map((p) => ({ p, l: liveFromGamefound(p, now) })));
  } catch (e) {
    console.log(`Gamefound actifs : ${e.message}`);
  }
  try {
    lists.push(...(await gamefoundList('Upcoming')).map((p) => ({ p, l: liveFromGamefoundUpcoming(p) })));
  } catch (e) {
    console.log(`Gamefound à venir : ${e.message}`);
  }
  out.radar = lists
    .filter(({ p }) => !known.has(p.projectUrlName))
    .map(({ p, l }) => ({ ...l, url: p.projectHomeUrl, creator: p.creatorName, tags: radarMatch(p.projectName, p.shortDescription) }))
    .filter((r) => r.tags.length)
    .sort((a, b) => b.tags.length - a.tags.length || (b.followers ?? 0) - (a.followers ?? 0));
  if (!json) {
    console.log(`\n=== Radar Gamefound (${out.radar.length}) — à vérifier, pas à publier tel quel ===`);
    for (const r of out.radar) console.log(`- ${r.title} (${r.creator}) [${r.tags.join(', ')}] ${r.state} ${r.endsAt ?? r.startsAt ?? ''} · ${r.followers ?? 0} abonnés\n  ${r.url}\n  ${(r.blurb ?? '').replace(/\s+/g, ' ').slice(0, 220)}`);
  }
}

if (json) console.log(JSON.stringify(out, null, 2));

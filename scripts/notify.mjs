#!/usr/bin/env node
// Notifications push (workflow « Notifications », toutes les heures). Surveille et ALERTE seulement :
// ne modifie jamais les fiches (la vérification du contenu reste faite par Claude pendant la veille).
//
// - Veille crowdfunding à jour : X nouveaux jeux, Y retirés (bilan de « crowdfunding apply »)
// - Fin de campagne d'un coup de cœur (fit 3) ou d'un jeu suivi par la famille : J-7, J-3, J-1
// - Giga fan (rang 4 choisi par la famille, families/{fid}/cfRanks) : date de lancement annoncée / modifiée, veille du
//   lancement, « c'est lancé », chaque actualité de l'éditeur, fin J-14/J-7/J-3/J-1/H-6 (sauf si pledgé), fiche modifiée
//   lors de la veille
// - Date de fin modifiée sur la plateforme (campagne prolongée…) pour un jeu suivi / coup de cœur
// - Pledges : nouvelle actualité (Kickstarter : flux Atom, titre + texte → détection « adresse / pledge manager » ;
//   Gamefound : nombre d'actualités), verrouillage des adresses J-30 / J-7 / J-1, adresse « à refaire » (hebdo)
//
//   node scripts/notify.mjs          exécution normale
//   node scripts/notify.mjs --dry    calcule et affiche sans envoyer ni enregistrer
//   node scripts/notify.mjs test     notification de test à tous les appareils abonnés
import { cert, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { XMLParser } from 'fast-xml-parser';
import * as webpush from 'web-push';
import { gamefoundList, gamefoundProject, kickstarterProject, liveFromGamefound, parseCampaignUrl } from './lib/crowdfunding-live.mjs';

const DAY = 86_400_000;
const args = new Set(process.argv.slice(2));
const dry = args.has('--dry');
const now = Date.now();

if (!process.env.FIREBASE_SERVICE_ACCOUNT) {
  console.error('FIREBASE_SERVICE_ACCOUNT manquant');
  process.exit(1);
}
initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
const db = getFirestore();

// ---------- clés VAPID (créées au premier lancement ; privée en config/push, admin uniquement) ----------
async function vapid() {
  const ref = db.doc('config/push');
  let cfg = (await ref.get()).data();
  if (!cfg?.privateKey) {
    const k = webpush.generateVAPIDKeys();
    cfg = { publicKey: k.publicKey, privateKey: k.privateKey, subject: 'mailto:ludotheque-notifications@users.noreply.github.com' };
    await ref.set(cfg);
    console.log('Clés VAPID créées');
  }
  const pub = db.doc('pushConfig/public');
  if ((await pub.get()).data()?.publicKey !== cfg.publicKey) await pub.set({ publicKey: cfg.publicKey });
  webpush.setVapidDetails(cfg.subject, cfg.publicKey, cfg.privateKey);
}

// ---------- abonnements ----------
async function subscriptions() {
  const snap = await db.collectionGroup('pushSubs').get();
  return snap.docs.map((d) => ({ ref: d.ref, familyId: d.data().familyId, sub: { endpoint: d.data().endpoint, keys: d.data().keys } }));
}

let sent = 0;
async function send(subs, payload) {
  console.log(`→ ${payload.title} — ${payload.body} (${subs.length} appareil(s))`);
  if (dry) return;
  for (const s of subs) {
    try {
      await webpush.sendNotification(s.sub, JSON.stringify(payload), { TTL: 86_400, urgency: 'normal' });
      sent++;
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) {
        await s.ref.delete();
        console.log('  · abonnement expiré supprimé');
      } else console.log(`  · échec d'envoi : ${e.statusCode ?? ''} ${e.message}`);
    }
  }
}

if (args.has('test')) {
  await vapid();
  const subs = await subscriptions();
  await send(subs, { title: 'Ludothèque', body: 'Test : les notifications arrivent bien 🎲', url: '/crowdfunding', tag: 'test' });
  console.log(`${sent} notification(s) envoyée(s).`);
  process.exit(0);
}

// ---------- état (ce qui a déjà été notifié / vu) ----------
const stateRef = db.doc('notifyState/main');
const state = (await stateRef.get()).data() ?? {};
const sentKeys = state.sent ?? {}; // clé → ISO
const feeds = state.feeds ?? {}; // `${fid}/${gid}` → { last?: ISO, count?: number }
const wasSent = (k) => Boolean(sentKeys[k]);
const markSent = (k) => {
  sentKeys[k] = new Date(now).toISOString();
};

/** Seuil franchi le plus serré non encore notifié (les seuils plus larges passés en même temps sont marqués) */
function dueThreshold(days, thresholds, keyOf) {
  const crossed = thresholds.filter((t) => days <= t).sort((a, b) => a - b);
  if (!crossed.length) return null;
  const t = crossed[0];
  if (wasSent(keyOf(t))) return null;
  for (const x of crossed) markSent(keyOf(x));
  return t;
}

const fmtDate = (iso) =>
  new Date(iso).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const fmtDay = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
const endTime = (e) => (e ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(e) ? `${e}T23:59:59` : e).getTime() : NaN);
const FR = { yes: 'VF', later: 'VF annoncée', unknown: 'VF ?', no: 'VO' };
const FIT = { 4: 'Giga fan', 3: 'Coup de cœur probable', 2: 'Bon candidat', 1: 'À surveiller' };
const GIGA = 4;
const exactDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s);

// ---------- données ----------
await vapid();
const subs = await subscriptions();
const subsOf = (fid) => subs.filter((s) => s.familyId === fid);
const campaigns = (await db.collection('crowdfunding').get()).docs.filter((d) => d.id !== '_scan').map((d) => ({ id: d.id, ...d.data() }));
const families = (await db.collection('families').get()).docs.map((d) => d.id);
const gamesByFamily = new Map();
for (const fid of families) {
  const g = await db.collection(`families/${fid}/games`).where('status', 'in', ['watch', 'pledged']).get();
  gamesByFamily.set(fid, g.docs.map((d) => ({ id: d.id, ...d.data() })));
}
const slugOf = (url) => parseCampaignUrl(url ?? '')?.slug;
// rangs choisis par chaque famille (remplacent celui de Claude)
const ranksByFamily = new Map();
for (const fid of families) {
  const r = await db.collection(`families/${fid}/cfRanks`).get();
  ranksByFamily.set(fid, new Map(r.docs.map((d) => [d.id, { fit: d.data().fit, since: d.data().updatedAt?.toMillis?.() ?? 0 }])));
}
const rankOf = (fid, c) => ranksByFamily.get(fid)?.get(c.id);
const fitOf = (fid, c) => rankOf(fid, c)?.fit ?? c.fit;

let upcomingCache;
async function gamefoundUpcoming() {
  if (!upcomingCache) upcomingCache = await gamefoundList('Upcoming').catch((e) => (console.log(`  · Gamefound à venir : ${e.message}`), []));
  return upcomingCache;
}

// données plateforme (une requête par campagne utile, mise en cache)
const liveCache = new Map();
async function liveOf(url) {
  const ref = parseCampaignUrl(url ?? '');
  if (!ref) return null;
  const k = `${ref.platform}:${ref.slug}`;
  if (!liveCache.has(k)) {
    let v = null;
    try {
      if (ref.platform === 'gamefound') {
        const p = await gamefoundProject(ref.slug);
        if (p) v = { state: liveFromGamefound(p, now).state, startsAt: p.campaignStartDate, endsAt: p.campaignEndDate, updateCount: p.updateCount, home: p.projectHomeUrl };
        else {
          // prélancement : seule la liste « à venir » donne la date de lancement (quand l'éditeur l'a fixée)
          const up = (await gamefoundUpcoming()).find((x) => x.projectUrlName === ref.slug);
          v = { state: 'upcoming', startsAt: up?.campaignStartDate ?? undefined };
        }
      } else {
        const p = await kickstarterProject(ref.creator, ref.slug, now);
        v = p ? { endsAt: p.endsAt, state: p.state } : { state: 'upcoming' };
      }
    } catch (e) {
      console.log(`  · ${url} : ${e.message}`);
    }
    liveCache.set(k, v);
  }
  return liveCache.get(k);
}

// ---------- 0. veille crowdfunding à jour (bilan écrit par « crowdfunding apply ») ----------
const scan = (await db.doc('crowdfunding/_scan').get()).data();
const diff = scan?.lastDiff;
if (diff?.at && !wasSent(`scan:${diff.at}`)) {
  markSent(`scan:${diff.at}`);
  const n = (k) => diff[k]?.length ?? 0;
  const parts = [
    n('added') ? `${n('added')} nouveau${n('added') > 1 ? 'x' : ''} jeu${n('added') > 1 ? 'x' : ''}${n('favorites') ? ` (dont coup de cœur : ${diff.favorites.join(', ')})` : ''}` : 'aucun nouveau jeu',
    n('removed') ? `${n('removed')} retiré${n('removed') > 1 ? 's' : ''}` : null,
    scan.live != null ? `${scan.live} en cours` : null,
  ].filter(Boolean);
  await send(subs, { title: '🎲 Veille crowdfunding à jour', body: parts.join(' · '), url: '/crowdfunding', tag: 'scan' });
}

// ---------- 1. fins de campagne + date modifiée ----------
for (const fid of families) {
  const games = gamesByFamily.get(fid);
  const followed = new Map(games.filter((g) => g.url).map((g) => [slugOf(g.url), g]));
  for (const c of campaigns) {
    const fg = followed.get(slugOf(c.url));
    const fit = fitOf(fid, c);
    const giga = fit === GIGA;
    if (fg?.status === 'pledged') continue; // déjà pledgé : pas de rappel de fin
    if ((fit ?? 0) < 3 && !fg) continue;
    if (c.status !== 'live' && !giga) continue;
    const live = await liveOf(c.url);
    if (c.status !== 'live' && live?.state !== 'live') continue;
    const end = endTime(live?.endsAt ?? c.endsAt);
    if (!Number.isFinite(end) || end < now) continue;

    // date de fin modifiée sur la plateforme
    const fileEnd = endTime(c.endsAt);
    if (live?.endsAt && Number.isFinite(fileEnd) && Math.abs(end - fileEnd) > 2 * 3_600_000) {
      const k = `cfdate:${fid}:${c.id}:${live.endsAt}`;
      if (!wasSent(k)) {
        markSent(k);
        console.log(`⚠ ${c.name} : fin ${c.endsAt} (fichier) ≠ ${live.endsAt} (plateforme) → à revérifier lors de la veille`);
        await send(subsOf(fid), { title: `📅 ${c.name} : date de fin modifiée`, body: `Désormais le ${fmtDate(live.endsAt)} (était le ${fmtDate(new Date(fileEnd).toISOString())})`, url: `/crowdfunding?c=${c.id}`, tag: `cf-${c.id}` });
      }
    }

    const days = (end - now) / DAY;
    const t = dueThreshold(days, giga ? [14, 7, 3, 1, 0.25] : [7, 3, 1], (x) => `cf:${fid}:${c.id}:J${x}`);
    if (t == null) continue;
    const entry = (c.pledges ?? []).filter((p) => p.price > 0).sort((a, b) => a.price - b.price)[0];
    const left = days <= 0.25 ? `Plus que ${Math.max(1, Math.ceil(days * 24))} h` : days < 1 ? 'Dernier jour' : `Plus que ${Math.ceil(days)} jour${Math.ceil(days) > 1 ? 's' : ''}`;
    await send(subsOf(fid), {
      title: `${giga ? '🔥' : '⏳'} ${left} : ${c.name}`,
      body: [giga ? 'Giga fan' : fg ? 'Jeu suivi' : FIT[fit], entry && `dès ${entry.price} ${entry.currency ?? 'EUR'}`, FR[c.french], `fin le ${fmtDate(new Date(end).toISOString())}`].filter(Boolean).join(' · '),
      url: `/crowdfunding?c=${c.id}`,
      tag: `cf-${c.id}`,
    });
  }
}

// ---------- 2. pledges : actualités + verrouillage d'adresse ----------
const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', isArray: (n) => n === 'entry' || n === 'link' });
// annonce explicite du verrouillage des adresses
export const ADDRESS_LOCK = /address(es)?\s+(will\s+(be\s+)?|are\s+(being\s+)?|get\s+)?lock|\block(ing|ed)?\s+(of\s+)?(your\s+|all\s+|the\s+)?(shipping\s+)?address|address\s+lock|verrouillage\s+des\s+adresses/i;
// pledge manager / questionnaire / adresse de livraison mentionnés
export const ADDRESS_HINT = /pledge\s?manager|backer\s+survey|\bbackerkit\b|pledgebox|crowd\s?ox|(shipping|delivery)\s+address|(update|confirm|check)\s+(your\s+)?(shipping\s+)?address|adresse\s+de\s+livraison/i;
const snippet = (text, re) => {
  const m = text.match(re);
  if (!m) return '';
  const i = Math.max(0, m.index - 60);
  return `…${text.slice(i, m.index + m[0].length + 60).trim()}…`;
};
const strip = (h = '') => String(h).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

async function kickstarterPosts(creator, slug) {
  const res = await fetch(`https://www.kickstarter.com/projects/${creator}/${slug}/posts.atom`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; LudothequeBot/1.0)', Accept: 'application/atom+xml' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Kickstarter flux HTTP ${res.status}`);
  const feed = xml.parse(await res.text()).feed ?? {};
  return (feed.entry ?? []).map((e) => ({
    title: strip(typeof e.title === 'object' ? e.title['#text'] : e.title),
    updated: e.updated ?? e.published,
    link: (e.link ?? []).find((l) => l.rel === 'alternate')?.href ?? e.link?.[0]?.href,
    text: strip(typeof e.content === 'object' ? e.content['#text'] : e.content).slice(0, 4000),
  }));
}

/** Nouvelles actualités d'une campagne (Kickstarter : flux Atom ; Gamefound : compteur). Premier passage = point de départ, sans notifier. */
async function news(fid, fk, name, url, appUrl, pledged) {
  const ref = parseCampaignUrl(url ?? '');
  const icon = pledged ? '📰' : '🔥';
  try {
    if (ref?.platform === 'kickstarter') {
      const posts = await kickstarterPosts(ref.creator, ref.slug).catch((e) => {
        if (/HTTP 404/.test(e.message)) return []; // prélancement
        throw e;
      });
      const latest = posts.map((x) => x.updated).sort().pop();
      const last = feeds[fk]?.last;
      if (last) {
        for (const post of posts.filter((x) => x.updated > last).reverse()) {
          const all = `${post.title} ${post.text}`;
          const lock = pledged && ADDRESS_LOCK.test(all);
          const hint = pledged && !lock && ADDRESS_HINT.test(all);
          await send(
            subsOf(fid),
            lock
              ? { title: `📮 ${name} : verrouillage des adresses annoncé ?`, body: `« ${post.title} » ${snippet(all, ADDRESS_LOCK)} — note la date dans l'app`, url: post.link ?? appUrl, tag: `upd-${fk}` }
              : hint
                ? { title: `📮 ${name} : pledge manager / adresse`, body: `« ${post.title} » ${snippet(all, ADDRESS_HINT)}`, url: post.link ?? appUrl, tag: `upd-${fk}` }
                : { title: `${icon} ${name} : nouvelle actualité`, body: `« ${post.title} »${pledged ? '' : ` ${post.text.slice(0, 120)}…`}`, url: post.link ?? appUrl, tag: `upd-${fk}` },
          );
        }
      }
      if (latest) feeds[fk] = { ...feeds[fk], last: latest };
    } else if (ref?.platform === 'gamefound') {
      const live = await liveOf(url);
      if (live?.updateCount != null) {
        const before = feeds[fk]?.count;
        if (before != null && live.updateCount > before) {
          const n = live.updateCount - before;
          await send(subsOf(fid), {
            title: `${icon} ${name} : ${n > 1 ? `${n} nouvelles actualités` : 'nouvelle actualité'}`,
            body: pledged ? 'Ouvre-la pour voir si le pledge manager ou le verrouillage des adresses est annoncé' : "Nouvelle annonce de l'éditeur sur Gamefound",
            url: `${live.home ?? url}/updates`,
            tag: `upd-${fk}`,
          });
        }
        feeds[fk] = { ...feeds[fk], count: live.updateCount };
      }
    }
  } catch (e) {
    console.log(`  · ${name} : ${e.message}`);
  }
}

for (const fid of families) {
  for (const g of gamesByFamily.get(fid).filter((x) => x.status === 'pledged')) {
    const p = g.pledge ?? {};
    const fk = `${fid}/${g.id}`;

    // a) actualités de la campagne (annonces d'adresse / pledge manager détectées)
    await news(fid, fk, g.name, g.url, `/jeu/${g.id}`, true);

    // b) verrouillage des adresses
    if (p.addressOk !== true && p.addressLock) {
      const days = (endTime(p.addressLock) - now) / DAY;
      if (days >= 0) {
        const t = dueThreshold(days, [30, 7, 1], (x) => `lock:${fid}:${g.id}:${p.addressLock}:J${x}`);
        if (t != null)
          await send(subsOf(fid), {
            title: `📮 Adresse : ${g.name}`,
            body: `Verrouillage des adresses ${days < 1 ? "aujourd'hui" : `dans ${Math.ceil(days)} j`} (${fmtDay(p.addressLock)}) : vérifie ton adresse de livraison`,
            url: p.managerUrl || `/jeu/${g.id}`,
            tag: `lock-${g.id}`,
          });
      }
    }

    // c) adresse « à refaire » (déménagement) : rappel hebdomadaire
    if (p.addressOk === false) {
      const week = Math.floor(now / (7 * DAY));
      const k = `moved:${fid}:${g.id}:${week}`;
      if (!wasSent(k)) {
        markSent(k);
        await send(subsOf(fid), { title: `🏠 Adresse à mettre à jour : ${g.name}`, body: "Tu as déménagé : mets l'adresse à jour dans le pledge manager, puis coche « À jour »", url: p.managerUrl || `/jeu/${g.id}`, tag: `moved-${g.id}` });
      }
    }
  }
}

// ---------- 3. Giga fan : lancement, actualités, fiche modifiée ----------
for (const fid of families) {
  const followed = new Map(gamesByFamily.get(fid).filter((g) => g.url).map((g) => [slugOf(g.url), g]));
  for (const c of campaigns.filter((x) => fitOf(fid, x) === GIGA)) {
    const fg = followed.get(slugOf(c.url));
    const live = await liveOf(c.url);
    const appUrl = `/crowdfunding?c=${c.id}`;
    const since = rankOf(fid, c)?.since ?? 0;

    // a) lancement : date fixée / modifiée, veille du jour J, c'est lancé
    const start = live?.startsAt ?? (exactDate(c.startsAt) ? c.startsAt : undefined);
    const startT = endTime(start);
    if ((live?.state ?? c.status) === 'upcoming' && Number.isFinite(startT) && startT > now) {
      const k = `giga-date:${fid}:${c.id}:${start}`;
      if (!wasSent(k)) {
        const moved = Object.keys(sentKeys).some((x) => x.startsWith(`giga-date:${fid}:${c.id}:`));
        markSent(k);
        await send(subsOf(fid), { title: `📅 ${c.name} : ${moved ? 'date de lancement modifiée' : 'date de lancement annoncée'}`, body: `Lancement le ${fmtDate(new Date(startT).toISOString())} sur ${c.platform === 'gamefound' ? 'Gamefound' : c.platform === 'kickstarter' ? 'Kickstarter' : c.platform}`, url: appUrl, tag: `giga-${c.id}` });
      }
      const t = dueThreshold((startT - now) / DAY, [1], (x) => `giga-soon:${fid}:${c.id}:${start}:J${x}`);
      if (t != null) await send(subsOf(fid), { title: `🚀 ${c.name} se lance demain`, body: `Le ${fmtDate(new Date(startT).toISOString())} : sois là au lancement (early birds, exclusivités jour 1)`, url: c.url, tag: `giga-${c.id}` });
    }
    const end = endTime(live?.endsAt ?? c.endsAt);
    if (live?.state === 'live' && (!Number.isFinite(end) || end > now) && !wasSent(`giga-live:${fid}:${c.id}`)) {
      markSent(`giga-live:${fid}:${c.id}`);
      // déjà en cours quand le rang a été posé : pas de « c'est lancé »
      if (!(Number.isFinite(startT) && since > startT)) {
        const entry = (c.pledges ?? []).filter((p) => p.price > 0).sort((a, b) => a.price - b.price)[0];
        await send(subsOf(fid), {
          title: `🔥 C'est lancé : ${c.name}`,
          body: [entry && `dès ${entry.price} ${entry.currency ?? 'EUR'}`, FR[c.french], Number.isFinite(end) && `fin le ${fmtDate(new Date(end).toISOString())}`].filter(Boolean).join(' · ') || 'La campagne est ouverte',
          url: c.url,
          tag: `giga-${c.id}`,
        });
      }
    }

    // b) actualités de l'éditeur (pledgé : déjà suivies avec le jeu)
    if (fg?.status !== 'pledged') await news(fid, `${fid}/cf:${c.id}`, c.name, c.url, appUrl, false);

    // c) fiche modifiée lors de la dernière veille
    const fields = diff?.changed?.[c.id];
    if (fields?.length) {
      const k = `giga-fiche:${fid}:${c.id}:${diff.at}:${fields.join(',')}`;
      if (!wasSent(k)) {
        markSent(k);
        await send(subsOf(fid), { title: `🔥 ${c.name} : fiche mise à jour`, body: `Nouveau : ${fields.join(', ')}`, url: appUrl, tag: `giga-${c.id}` });
      }
    }
  }
}

// ---------- état ----------
for (const [k, v] of Object.entries(sentKeys)) if (now - Date.parse(v) > 120 * DAY) delete sentKeys[k];
if (!dry) await stateRef.set({ sent: sentKeys, feeds, ranAt: FieldValue.serverTimestamp() });
console.log(`${subs.length} appareil(s) abonné(s), ${sent} notification(s) envoyée(s)${dry ? ' (simulation)' : ''}.`);

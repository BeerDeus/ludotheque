#!/usr/bin/env node
// Veille promos (workflow « Promos », une fois par jour) : pour chaque jeu en wishlist / à surveiller, cherche le jeu
// chez Philibert, BCD Jeux, Ludum et Espritjeu, enregistre les offres dans `deals` (fiche du jeu, affichées dans l'app)
// et notifie les promos (prix barré par la boutique, ou baisse ≥ 5 % depuis le dernier relevé) en stock.
// Ne touche à aucun champ saisi par l'utilisateur ; `dealsIgnore` (URLs « pas le bon produit ») est respecté.
//
//   node scripts/deals.mjs                 exécution normale
//   node scripts/deals.mjs --dry           relève et affiche sans écrire ni notifier
//   node scripts/deals.mjs --name "Nom"    teste la recherche d'un nom (sans Firestore)
//   node scripts/deals.mjs --if-stale 18   ne relève que si le dernier relevé a plus de 18 h (créneaux planifiés multiples)
import { cert, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import * as webpush from 'web-push';
import { SHOPS, bestOffer, promoOf, searchShop } from './lib/shops.mjs';

const argv = process.argv.slice(2);
const dry = argv.includes('--dry');
const nameArg = argv.includes('--name') ? argv[argv.indexOf('--name') + 1] : null;
const staleHours = argv.includes('--if-stale') ? Number(argv[argv.indexOf('--if-stale') + 1]) : null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = new Date().toISOString();

/** Offres d'un jeu dans toutes les boutiques (une requête par boutique, espacées) */
async function offersFor(name, opts = {}) {
  const out = [];
  for (const key of Object.keys(SHOPS)) {
    try {
      const items = await searchShop(key, name).catch(async () => (await sleep(5000), searchShop(key, name))); // 1 nouvelle tentative
      const offer = bestOffer(items, name, opts);
      if (offer) out.push({ shop: key, ...offer });
    } catch (e) {
      console.log(`  · ${SHOPS[key].label} : ${e.message}`);
    }
    await sleep(1500);
  }
  return out;
}

const fmt = (o) => `${SHOPS[o.shop].label} ${o.price} €${o.regular ? ` (au lieu de ${o.regular} €)` : ''}${o.inStock === false ? ' — rupture' : ''} · ${o.title}`;

if (nameArg) {
  for (const o of await offersFor(nameArg)) console.log(fmt(o), '\n   ', o.url);
  process.exit(0);
}

if (!process.env.FIREBASE_SERVICE_ACCOUNT) {
  console.error('FIREBASE_SERVICE_ACCOUNT manquant');
  process.exit(1);
}
initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
const db = getFirestore();

// ---------- push ----------
const push = (await db.doc('config/push').get()).data();
if (push?.privateKey) webpush.setVapidDetails(push.subject, push.publicKey, push.privateKey);
const subs = (await db.collectionGroup('pushSubs').get()).docs.map((d) => ({ ref: d.ref, familyId: d.data().familyId, sub: { endpoint: d.data().endpoint, keys: d.data().keys } }));
const stateRef = db.doc('notifyState/deals');
const state = (await stateRef.get()).data();
if (staleHours && state?.ranAt && Date.now() - state.ranAt.toMillis() < staleHours * 3_600_000) {
  console.log(`Déjà relevé le ${state.ranAt.toDate().toISOString()} (moins de ${staleHours} h) : rien à faire.`);
  process.exit(0);
}
const sentKeys = state?.sent ?? {};
let sent = 0;
async function notify(fid, payload) {
  console.log(`→ ${payload.title} — ${payload.body}`);
  if (dry || !push?.privateKey) return;
  for (const s of subs.filter((x) => x.familyId === fid)) {
    try {
      await webpush.sendNotification(s.sub, JSON.stringify(payload), { TTL: 86_400, urgency: 'normal' });
      sent++;
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) await s.ref.delete();
      else console.log(`  · échec d'envoi : ${e.statusCode ?? ''} ${e.message}`);
    }
  }
}

// ---------- relevé ----------
let checked = 0;
let promos = 0;
for (const fam of (await db.collection('families').get()).docs) {
  const games = await fam.ref.collection('games').where('status', 'in', ['wishlist', 'watch']).get();
  for (const doc of games.docs) {
    const g = doc.data();
    const prev = new Map((g.deals?.offers ?? []).map((o) => [o.shop, o]));
    console.log(`${g.name}`);
    const offers = (await offersFor(g.name, { ignore: g.dealsIgnore ?? [] })).map((o) => {
      const before = prev.get(o.shop);
      const promo = promoOf(o, before?.url === o.url ? before : undefined) ?? (before?.promo && before.url === o.url && o.price <= before.price ? before.promo : null);
      return { ...o, ...(promo ? { promo, promoSince: before?.promo && before.url === o.url ? (before.promoSince ?? now) : now } : {}) };
    });
    checked++;
    for (const o of offers) console.log(`  ${o.promo ? '🏷️ ' : ''}${fmt(o)}`);

    // promos (sauf rupture certaine) : une notification par boutique et par prix
    for (const o of offers.filter((x) => x.promo && x.inStock !== false)) {
      promos++;
      const k = `${fam.id}:${doc.id}:${o.shop}:${o.price}`;
      if (sentKeys[k]) continue;
      sentKeys[k] = now;
      await notify(fam.id, {
        title: `🏷️ Promo : ${g.name} −${o.promo.pct} %`,
        body: `${o.price.toFixed(2).replace('.', ',')} € chez ${SHOPS[o.shop].label} (au lieu de ${o.promo.from.toFixed(2).replace('.', ',')} €)`,
        url: o.url,
        tag: `deal-${doc.id}`,
      });
    }
    if (!dry) {
      // Firestore refuse les valeurs undefined (prix barré absent, stock inconnu…)
      const clean = offers.map((o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)));
      await doc.ref.update({ deals: { at: now, offers: clean } }).catch((e) => console.log(`  ✗ écriture : ${e.message}`));
      await stateRef.set({ sent: sentKeys }, { merge: true }); // une promo notifiée ne l'est pas deux fois, même si la suite échoue
    }
  }
}

const DAY = 86_400_000;
for (const [k, v] of Object.entries(sentKeys)) if (Date.now() - Date.parse(v) > 60 * DAY) delete sentKeys[k];
if (!dry) await stateRef.set({ sent: sentKeys, ranAt: FieldValue.serverTimestamp() });
console.log(`${checked} jeu(x) relevé(s), ${promos} promo(s) en stock, ${sent} notification(s) envoyée(s)${dry ? ' (simulation)' : ''}.`);

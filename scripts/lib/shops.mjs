// Veille promos : recherche d'un jeu dans les boutiques FR (pages de recherche publiques, une requête par boutique)
// → offres { shop, title, url, price, regular?, inStock? } (inStock absent = inconnu). Fonctions de parsing pures (testées sur des extraits HTML).
// Play-in : résultats chargés en JavaScript côté navigateur → non pris en charge.

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

const ENT = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', acirc: 'â', ccedil: 'ç', ocirc: 'ô', ucirc: 'û', icirc: 'î', iuml: 'ï', euro: '€', rsquo: '’', oelig: 'œ' };
export const decode = (s = '') =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
const text = (s = '') => decode(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
/** « 1 234,56 € » → 1234.56 */
export const euros = (s = '') => {
  const m = decode(s).replace(/\s/g, '').match(/(\d+(?:[.,]\d{1,2})?)€/) ?? decode(s).replace(/\s/g, '').match(/(\d+[.,]\d{2})/);
  return m ? Number(m[1].replace(',', '.')) : undefined;
};
const pick = (s, re) => s.match(re)?.[1];
const abs = (base, href) => (href ? new URL(decode(href), base).href : undefined);

// ---------------------------------------------------------------- boutiques

export const SHOPS = {
  philibert: {
    label: 'Philibert',
    search: (q) => `https://www.philibertnet.com/fr/recherche?search_query=${encodeURIComponent(q)}`,
    parse(html) {
      return html
        .split(/<div[^>]*\bclass="product-card (?=[^"]*product-card--)/)
        .slice(1)
        .map((b) => ({
          title: text(pick(b, /class="[^"]*product-card__title[^"]*"[^>]*>([\s\S]*?)<\/a>/)),
          url: abs('https://www.philibertnet.com', pick(b, /class="[^"]*product-card__title[^"]*"[^>]*href="([^"]+)"/) ?? pick(b, /href="([^"]+)"[^>]*class="[^"]*product-card__title/)),
          price: euros(pick(b, /class="product-card__price [^"]*"[^>]*>([^<]*)</)),
          regular: euros(pick(b, /class="product-card__price--old[^"]*"[^>]*>([^<]*)</)),
          // stock chargé en JavaScript après coup : inconnu depuis la recherche
          used: /bg-badge-secondhand|Occasion<\/span>/.test(b),
        }));
    },
  },
  bcd: {
    label: 'BCD Jeux',
    search: (q) => `https://www.bcd-jeux.fr/recherche?controller=search&s=${encodeURIComponent(q)}`,
    // HTML parfois minifié (attributs sans guillemets)
    parse(html) {
      return html
        .split(/<article[^>]*product-miniature/)
        .slice(1)
        .map((b) => ({
          title: text(pick(b, /product-title["']?>\s*<a[^>]*>([\s\S]*?)<\/a>/)),
          url: abs('https://www.bcd-jeux.fr', pick(b, /product-title["']?>\s*<a href=["']?([^"'\s>]+)/)),
          price: euros(pick(b, /class=["']?[^"'>]*(?<![-\w])price["']?[^>]*>([^<]*)</)),
          regular: euros(pick(b, /class=["']?regular-price["']?[^>]*>([^<]*)</)),
          inStock: !/class=['"]?indisponible|Out of stock/i.test(b),
        }));
    },
  },
  ludum: {
    label: 'Ludum',
    search: (q) => `https://www.ludum.fr/rechercher?s=${encodeURIComponent(q)}`,
    parse(html) {
      return html
        .split(/<article[^>]*product-miniature/)
        .slice(1)
        .map((b) => {
          const content = pick(b, /class="price[^"]*"[^>]*content="([\d.]+)"/);
          return {
            title: text(pick(b, /class="product-title[^"]*">\s*<a[^>]*>([\s\S]*?)<\/a>/)),
            url: abs('https://www.ludum.fr', pick(b, /class="product-title[^"]*">\s*<a href="([^"]+)"/)),
            // la remise « Ludovor » (fidélité, .miniludoreduc) n'est pas une promo
            price: content ? Number(content) : euros(pick(b, /class="price[^"]*"[^>]*>([^<]*)/)),
            regular: euros(pick(b, /class="regular-price"[^>]*>([^<]*)</)),
            inStock: !/out-of-stock|rupture|indisponible/i.test(pick(b, /class="product-flags[\s\S]*?<\/ul>/) ?? ''),
          };
        });
    },
  },
  espritjeu: {
    label: 'Espritjeu',
    charset: 'windows-1252',
    search: (q) => `https://www.espritjeu.com/dhtml/resultat_recherche.php?keywords=${encodeURIComponent(q)}`,
    parse(html) {
      return html
        .split(/class="product_box /)
        .slice(1)
        .map((b) => {
          // bloc prix : prix barré éventuel + prix actuel → le plus bas = prix, le plus haut = prix normal
          const block = pick(b, /<!-- PRICE -->([\s\S]*?)<!-- END PRICE -->/) ?? '';
          const amounts = [...decode(block).replace(/<[^>]+>/g, ' ').matchAll(/(\d+(?:[.,]\d{2})?)\s*€/g)].map((m) => Number(m[1].replace(',', '.')));
          const price = amounts.length ? Math.min(...amounts) : undefined;
          const max = amounts.length ? Math.max(...amounts) : undefined;
          return {
            title: text(pick(b, /class="bp_designation">\s*<a[^>]*>([\s\S]*?)<\/a>/)),
            url: abs('https://www.espritjeu.com', pick(b, /class="bp_designation">\s*<a href="([^"]+)"/)),
            price,
            regular: max && price && max > price ? max : undefined,
            inStock: !/articleRupture/.test(b),
          };
        });
    },
  },
};

// ---------------------------------------------------------------- correspondance nom du jeu ↔ titre boutique

export const norm = (s = '') =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[’']/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
// mots ignorés dans le titre boutique (édition, langue, éditeur…)
const NOISE = new Set(['vf', 'fr', 'version', 'francaise', 'edition', 'jeu', 'de', 'base', 'boite', 'le', 'la', 'les', 'l', 'the', 'du', 'des', 'et', 'a', 'nouvelle', 'new', 'deuxieme', 'seconde', '2e', '2eme', '2nd', 'second']);
const EDITION = new Set(['deluxe', 'collector', 'integrale', 'ultimate', 'anniversaire', 'revisee', 'definitive', 'big', 'box', 'retail', 'standard', 'reimpression', 'nouveau', 'format']);
// produits à écarter (sauf si le nom du jeu les contient)
const EXCLUDE = ['occasion', 'extension', 'rangement', 'insert', 'sleeve', 'sleeves', 'protege', 'proteges', 'playmat', 'tapis', 'goodies', 'upgrade', 'kit', 'promo', 'promos', 'metal', 'coins', 'organizer', 'deck', 'booster', 'puzzle', 'ext', 'vignettes', 'autocollants', 'stickers', 'set', 'cartes', 'anglaise', 'english', 'en', 'allemand', 'deutsch', 'figurine', 'figurines', 'peinture', 'livre', 'roman', 'bd', 'boardgame', 'pack'];

/** Score de correspondance (0 = rejet, plus haut = meilleur) */
export function matchScore(name, title, publisher) {
  const want = norm(name).split(' ').filter((w) => w && !NOISE.has(w));
  const got = norm(title).split(' ').filter(Boolean);
  if (!want.length || !got.length) return 0;
  const gotSet = new Set(got);
  if (!want.every((w) => gotSet.has(w))) return 0;
  const wantSet = new Set(norm(name).split(' '));
  if (got.some((w) => EXCLUDE.includes(w) && !wantSet.has(w))) return 0;
  const pub = new Set(norm(publisher ?? '').split(' '));
  const extra = got.filter((w) => !wantSet.has(w) && !NOISE.has(w) && !pub.has(w) && !/^\d{13}$/.test(w));
  // mots en plus tolérés : seulement des mentions d'édition (« Aeon's End » ≠ « Aeon's End - Les Parias »)
  if (extra.some((w) => !EDITION.has(w) && !/^(19|20)\d{2}$/.test(w))) return 0;
  return 10 - extra.length;
}

/** Meilleure offre d'une boutique pour un jeu (null si rien de sûr) */
export function bestOffer(items, name, { ignore = [], publisher } = {}) {
  let best = null;
  for (const it of items) {
    if (!it.title || !it.url || !(it.price > 0) || it.used || ignore.includes(it.url)) continue;
    const score = matchScore(name, it.title, publisher);
    if (score > 0 && (!best || score > best.score || (score === best.score && it.inStock !== false && best.inStock === false))) best = { ...it, score };
  }
  if (!best) return null;
  const { score, used, ...offer } = best;
  void score;
  void used;
  return offer;
}

export async function searchShop(key, query) {
  const shop = SHOPS[key];
  const res = await fetch(shop.search(query), { headers: { 'User-Agent': UA, 'Accept-Language': 'fr-FR,fr;q=0.9', Accept: 'text/html' }, redirect: 'follow', signal: AbortSignal.timeout(25_000) });
  if (!res.ok) throw new Error(`${shop.label} HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const charset = shop.charset ?? res.headers.get('content-type')?.match(/charset=([\w-]+)/i)?.[1] ?? 'utf-8';
  return shop.parse(new TextDecoder(/1252|8859/.test(charset) ? 'windows-1252' : 'utf-8').decode(buf));
}

/** Promo : prix barré par la boutique, ou baisse ≥ 5 % par rapport au dernier prix relevé */
export function promoOf(offer, previous) {
  if (offer.regular && offer.regular > offer.price * 1.02) return { from: offer.regular, pct: Math.round((1 - offer.price / offer.regular) * 100), kind: 'shop' };
  if (previous?.price && offer.price <= previous.price * 0.95) return { from: previous.price, pct: Math.round((1 - offer.price / previous.price) * 100), kind: 'drop' };
  return null;
}

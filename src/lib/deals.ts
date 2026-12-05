// Veille promos : offres relevées chaque jour par la CI (scripts/deals.mjs) dans `game.deals`
import type { DealOffer, Game } from './types';

export const SHOP_LABEL: Record<DealOffer['shop'], string> = { philibert: 'Philibert', bcd: 'BCD Jeux', ludum: 'Ludum', espritjeu: 'Espritjeu' };

export const euro = (n: number) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);

/** offres visibles (hors « pas le bon produit »), la moins chère d'abord, ruptures en dernier */
export const offersOf = (g: Game) =>
  [...(g.deals?.offers ?? [])].filter((o) => !g.dealsIgnore?.includes(o.url)).sort((a, b) => Number(b.inStock !== false) - Number(a.inStock !== false) || a.price - b.price);

/** meilleure promo en stock (pour le badge de la carte) */
export const bestPromo = (g: Game) =>
  offersOf(g)
    .filter((o) => o.promo && o.inStock !== false)
    .sort((a, b) => (b.promo?.pct ?? 0) - (a.promo?.pct ?? 0))[0];

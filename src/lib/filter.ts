import type { Filters } from './context';
import { isEnriched, normalize, relevantPrice } from './format';
import { bestPromo } from './deals';
import { lastPlayed, levelOf, playsCount } from './levels';
import { isPlayable, type Game } from './types';

export function applyFilters(games: Game[], f: Filters): Game[] {
  const q = normalize(f.q);
  const out = games.filter((g) => {
    if (f.status === 'wants' ? isPlayable(g.status) : f.status === 'playable' ? !isPlayable(g.status) : f.status !== 'all' && g.status !== f.status) return false;
    if (f.pendingOnly && isEnriched(g)) return false;
    if (f.incompleteOnly && !g.missingParts?.trim()) return false;
    if (f.levels?.length) {
      const l = levelOf(g).level;
      if (!l || !f.levels.includes(l)) return false;
    }
    if (f.modes?.length && (!g.mode || !f.modes.includes(g.mode))) return false;
    if (f.neverPlayed && playsCount(g) > 0) return false;
    if (f.loanedOnly && !g.loanedTo?.trim()) return false;
    if (f.promoOnly && !bestPromo(g)) return false;
    if (f.age != null && g.ageMin && g.ageMin > f.age) return false;
    if (q) {
      const hay = `${g.name} ${g.tags.join(' ')} ${g.shop ?? ''} ${g.heldBy ?? ''} ${g.notes} ${(g.expansions ?? []).map((e) => e.name).join(' ')}`;
      if (!normalize(hay).includes(q)) return false;
    }
    if (f.tags.length && !f.tags.every((t) => g.tags.includes(t))) return false;
    if (f.players != null) {
      const min = g.playersMin || 1;
      const max = g.playersMax || min;
      if (f.players < min || f.players > max) return false;
    }
    if (f.maxDuration != null && g.durationMin && g.durationMin > f.maxDuration) return false;
    return true;
  });

  const dir = f.dir === 'asc' ? 1 : -1;
  // valeurs manquantes toujours en fin de liste
  const num = (a?: number, b?: number) => {
    const ma = a == null || a === 0;
    const mb = b == null || b === 0;
    if (ma && mb) return 0;
    if (ma) return 1;
    if (mb) return -1;
    return (a - b) * dir;
  };
  const byName = (a: Game, b: Game) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' });

  return out.sort((a, b) => {
    let r = 0;
    switch (f.sort) {
      case 'name':
        r = byName(a, b) * dir;
        break;
      case 'rating':
      {
        // « croissant » = mieux notés d'abord ; non notés toujours en fin
        const ra = a.myRating ?? 0;
        const rb = b.myRating ?? 0;
        r = !ra || !rb ? (!ra && !rb ? 0 : !ra ? 1 : -1) : (rb - ra) * dir;
        break;
      }
      case 'plays':
        r = num(playsCount(b), playsCount(a)) * (f.dir === 'asc' ? 1 : -1);
        break;
      case 'lastPlayed': {
        const la = lastPlayed(a) ?? '';
        const lb = lastPlayed(b) ?? '';
        r = !la || !lb ? (!la && !lb ? 0 : !la ? 1 : -1) : lb.localeCompare(la) * (f.dir === 'asc' ? 1 : -1);
        break;
      }
      case 'priority':
        r = (a.priority - b.priority) * dir;
        break;
      case 'price':
        r = num(relevantPrice(a), relevantPrice(b));
        break;
      case 'duration':
        r = num(a.durationMin, b.durationMin);
        break;
      case 'recent':
        r = ((a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0)) * -dir;
        break;
    }
    return r || byName(a, b);
  });
}

/** propriétaires déjà saisis (statut nearby), pour l'autocomplétion */
export const allHolders = (games: Game[]) =>
  Array.from(new Set(games.map((g) => g.heldBy?.trim()).filter((h): h is string => !!h))).sort((a, b) => a.localeCompare(b, 'fr'));

export const allTags = (games: Game[]) =>
  Array.from(new Set(games.flatMap((g) => g.tags ?? []))).sort((a, b) => a.localeCompare(b, 'fr'));

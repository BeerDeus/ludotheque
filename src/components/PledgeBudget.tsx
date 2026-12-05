import { useState } from 'react';
import { Link } from 'react-router';
import type { Campaign } from '../lib/crowdfunding';
import { normalize } from '../lib/format';
import { deliveryDate, monthFr, monthsBetween, pledgeTotal } from '../lib/pledge';
import type { Game } from '../lib/types';
import { cx } from '../lib/ui';
import Icon from './Icon';

const money = (n: number, currency = 'EUR') => new Intl.NumberFormat('fr-FR', { style: 'currency', currency, maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);
const slugOf = (url?: string) => (url ?? '').replace(/[?#].*$/, '').replace(/\/+$/, '').split('/').slice(-2).join('/').toLowerCase();

/** Totaux par devise (EUR d'abord) */
function totals(games: Game[]) {
  const m = new Map<string, number>();
  for (const g of games) {
    const t = pledgeTotal(g.pledge);
    if (!t) continue;
    const cur = g.pledge?.currency ?? 'EUR';
    m.set(cur, (m.get(cur) ?? 0) + t);
  }
  return [...m].sort(([a], [b]) => (a === 'EUR' ? -1 : b === 'EUR' ? 1 : a.localeCompare(b)));
}
const fmtTotals = (t: [string, number][]) => (t.length ? t.map(([c, n]) => money(n, c)).join(' + ') : '—');

interface Row {
  game: Game;
  date: Date | null;
  /** livraison repoussée par la campagne (veille) : nouvelle estimation */
  pushed?: { label: string; months: number };
  late: number;
}

function rows(pledged: Game[], campaigns: Campaign[], now: number): Row[] {
  return pledged
    .map((game) => {
      const date = deliveryDate(game.pledge?.delivery);
      const c = campaigns.find((x) => (game.url && slugOf(x.url) === slugOf(game.url)) || normalize(x.name) === normalize(game.name));
      const cDate = deliveryDate(c?.delivery);
      const pushed = date && cDate && monthsBetween(date, cDate) >= 1 ? { label: c!.delivery!, months: monthsBetween(date, cDate) } : undefined;
      const eff = pushed ? cDate : date;
      return { game, date: eff, pushed, late: eff && eff.getTime() < now ? Math.max(1, monthsBetween(eff, new Date(now))) : 0 };
    })
    .sort((a, b) => (a.date?.getTime() ?? Infinity) - (b.date?.getTime() ?? Infinity));
}

/** Budget des pledges : engagé, frise des livraisons (retards, reports), historique. `compact` : résumé dépliable. */
export default function PledgeBudget({ games, campaigns = [], compact }: { games: Game[]; campaigns?: Campaign[]; compact?: boolean }) {
  const [open, setOpen] = useState(!compact);
  const [now] = useState(() => Date.now());
  const pledged = games.filter((g) => g.status === 'pledged');
  const received = games.filter((g) => g.status === 'owned' && g.pledge && (g.pledge.amount != null || g.pledge.receivedAt));
  if (!pledged.length && !received.length) return null;

  const list = rows(pledged, campaigns, now);
  const late = list.filter((r) => r.late).length;
  const next = list.find((r) => r.date && !r.late);
  const engaged = totals(pledged);
  const missingAmount = pledged.filter((g) => g.pledge?.amount == null).length;

  // par année de pledge (tous, reçus compris)
  const byYear = new Map<string, Game[]>();
  for (const g of [...pledged, ...received]) {
    const y = g.pledge?.pledgedAt?.slice(0, 4);
    if (y) byYear.set(y, [...(byYear.get(y) ?? []), g]);
  }
  const delays = received
    .filter((g) => g.pledge?.pledgedAt && g.pledge.receivedAt)
    .map((g) => monthsBetween(new Date(`${g.pledge!.pledgedAt}T12:00:00`), new Date(`${g.pledge!.receivedAt}T12:00:00`)));
  const avgDelay = delays.length ? Math.round(delays.reduce((s, n) => s + n, 0) / delays.length) : null;

  const summary = [
    `${pledged.length} en attente`,
    engaged.length ? `${fmtTotals(engaged)} engagés` : null,
    next?.date ? `prochaine livraison ${monthFr(next.date)}` : null,
  ].filter(Boolean);

  return (
    <section className="card overflow-hidden border-orange-500/40">
      <button
        className={cx('flex w-full items-center gap-2 p-3 text-left', !compact && 'pointer-events-none')}
        onClick={() => compact && setOpen((o) => !o)}
        aria-expanded={open}
        tabIndex={compact ? 0 : -1}
      >
        <Icon name="parcel" className="size-5 shrink-0 text-orange-600 dark:text-orange-400" />
        <span className="min-w-0 flex-1">
          <span className="font-display block text-[15px] font-semibold">Mes pledges</span>
          <span className="block truncate text-xs text-slate-600 dark:text-slate-400">
            {summary.join(' · ')}
            {late > 0 && <strong className="text-red-700 dark:text-red-400"> · {late} en retard</strong>}
          </span>
        </span>
        {compact && <Icon name="down" className={cx('size-4 shrink-0 text-slate-400 transition', open && 'rotate-180')} />}
      </button>

      {open && (
        <div className="flex flex-col gap-3 px-3 pb-3">
          {pledged.length > 0 && (
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-orange-500/10 p-2">
                <span className="font-display block text-lg leading-tight font-bold">{fmtTotals(engaged)}</span>
                <span className="text-[11px] text-slate-500">engagés (port compris)</span>
              </div>
              <div className="rounded-xl bg-slate-500/10 p-2">
                <span className="font-display block text-lg leading-tight font-bold">{pledged.length}</span>
                <span className="text-[11px] text-slate-500">en attente</span>
              </div>
              <div className={cx('rounded-xl p-2', late ? 'bg-red-500/10' : 'bg-emerald-500/10')}>
                <span className={cx('font-display block text-lg leading-tight font-bold', late > 0 && 'text-red-700 dark:text-red-400')}>{late}</span>
                <span className="text-[11px] text-slate-500">en retard</span>
              </div>
            </div>
          )}
          {missingAmount > 0 && <p className="text-xs text-slate-500">{missingAmount} pledge{missingAmount > 1 ? 's' : ''} sans montant : à compléter dans la fiche du jeu.</p>}

          {list.length > 0 && (
            <ol className="relative flex flex-col gap-2 border-l-2 border-orange-500/30 pl-3">
              {list.map(({ game, date, pushed, late: lateMonths }) => (
                <li key={game.id} className="relative">
                  <span
                    className={cx(
                      'absolute top-1.5 -left-[19px] size-2.5 rounded-full ring-2 ring-slate-50 dark:ring-slate-900',
                      lateMonths ? 'bg-red-500' : pushed ? 'bg-amber-500' : date ? 'bg-orange-500' : 'bg-slate-400',
                    )}
                  />
                  <Link to={`/jeu/${game.id}`} className="flex items-baseline gap-2 text-sm">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{game.name}</span>
                      <span className="block text-xs text-slate-500">
                        {date ? `Livraison ${monthFr(date)}` : game.pledge?.delivery ? `Livraison « ${game.pledge.delivery} »` : 'Livraison inconnue'}
                        {game.pledge?.platform ? ` · ${game.pledge.platform}` : ''}
                      </span>
                      {lateMonths > 0 && <span className="block text-xs font-semibold text-red-700 dark:text-red-400">En retard de {lateMonths} mois</span>}
                      {pushed && (
                        <span className="block text-xs text-amber-700 dark:text-amber-400">
                          Repoussée de {pushed.months} mois (prévu {game.pledge?.delivery}, maintenant {pushed.label})
                        </span>
                      )}
                    </span>
                    {pledgeTotal(game.pledge) > 0 && <span className="shrink-0 text-sm font-semibold tabular-nums">{money(pledgeTotal(game.pledge), game.pledge?.currency)}</span>}
                  </Link>
                </li>
              ))}
            </ol>
          )}

          {(byYear.size > 0 || received.length > 0) && (
            <div className="flex flex-col gap-1 border-t border-slate-200 pt-2 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
              {byYear.size > 0 && (
                <p>
                  Par année de pledge :{' '}
                  {[...byYear]
                    .sort(([a], [b]) => b.localeCompare(a))
                    .map(([y, gs]) => `${y} : ${fmtTotals(totals(gs))} (${gs.length})`)
                    .join(' · ')}
                </p>
              )}
              {received.length > 0 && (
                <p>
                  Reçus : {received.length} ({fmtTotals(totals(received))}){avgDelay != null ? ` · délai moyen ${avgDelay} mois entre pledge et réception` : ''}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

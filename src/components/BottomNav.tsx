import { useLocation, useNavigate } from 'react-router';
import { isPlayableFilter, isWants, useGames, type StatusFilter } from '../lib/context';
import { loadSeen, useScanMeta } from '../lib/crowdfunding';
import { pledgeAlerts } from '../lib/pledge';
import { isPlayable } from '../lib/types';
import { cx } from '../lib/ui';
import Icon, { type IconName } from './Icon';

type TabKey = 'all' | 'playable' | 'wants' | 'crowdfunding';

const TABS: Record<TabKey, { label: string; icon: IconName }> = {
  all: { label: 'Tous', icon: 'tower' },
  playable: { label: 'Jouables', icon: 'shield' },
  wants: { label: 'Envies', icon: 'potion' },
  crowdfunding: { label: 'Financements', icon: 'chest' },
};

/** Barre d'onglets du bas : collection (tous / jouables = à nous + chez les proches), envies (wishlist + surveillés), crowdfunding + bouton d'ajout */
export default function BottomNav({ onAdd, wantedExpansions = 0 }: { onAdd: () => void; wantedExpansions?: number }) {
  const { games, filters, setFilters } = useGames();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const cf = useScanMeta();
  const onCrowdfunding = pathname.startsWith('/crowdfunding');
  const cfFresh = (cf?.scannedAt?.toMillis() ?? 0) > loadSeen();
  const addressAlert = pledgeAlerts(games).length > 0;

  const isActive = (k: TabKey) =>
    k === 'crowdfunding' ? onCrowdfunding : !onCrowdfunding && (k === 'wants' ? isWants(filters.status) : k === 'playable' ? isPlayableFilter(filters.status) : filters.status === k);

  const count = (k: TabKey) => {
    if (k === 'all') return games.length;
    if (k === 'playable') return games.filter((g) => isPlayable(g.status)).length;
    if (k === 'wants') return games.filter((g) => !isPlayable(g.status)).length + wantedExpansions;
    return cf?.live ?? 0;
  };

  const go = (k: TabKey) => {
    if (k === 'crowdfunding') navigate('/crowdfunding');
    else {
      // les onglets Jouables / Envies gardent leur sous-filtre courant s'il y en a un
      const status: StatusFilter =
        k === 'wants' ? (isWants(filters.status) ? filters.status : 'wants') : k === 'playable' ? (isPlayableFilter(filters.status) ? filters.status : 'playable') : k;
      setFilters({ status });
      if (onCrowdfunding) navigate('/');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const tab = (k: TabKey) => {
    const active = isActive(k);
    const n = count(k);
    const highlight = k === 'crowdfunding' && cfFresh;
    return (
      <button
        key={k}
        onClick={() => go(k)}
        className={cx(
          'relative flex flex-1 flex-col items-center gap-0.5 pt-2 pb-1.5 text-[11px] font-medium transition',
          active ? 'text-accent-600 dark:text-accent-400' : 'text-slate-500 dark:text-slate-400',
        )}
        aria-current={active ? 'page' : undefined}
        aria-label={k === 'crowdfunding' ? `${TABS[k].label}${n ? ` (${n} en cours)` : ''}` : undefined}
      >
        {active && <span className="absolute top-0 h-0.5 w-8 rounded-full bg-accent-500" />}
        <span className="relative">
          <Icon name={TABS[k].icon} className="size-6" />
          {k === 'wants' && addressAlert && (
            <span className="absolute -bottom-0.5 -left-1.5 grid size-3.5 place-items-center rounded-full bg-red-600 text-[9px] font-bold text-white ring-2 ring-slate-50 dark:ring-slate-950" title="Adresse de pledge à vérifier">
              !
            </span>
          )}
          {n > 0 && (
            <span
              className={cx(
                'absolute -top-1.5 -right-3 min-w-[1.15rem] rounded-full px-1 text-center text-[10px] leading-[1.15rem] font-semibold',
                active || highlight ? 'bg-accent-500 text-white dark:text-slate-950' : 'bg-slate-300 text-slate-700 dark:bg-slate-700 dark:text-slate-200',
                highlight && !active && 'animate-pulse',
              )}
            >
              {n}
            </span>
          )}
        </span>
        {TABS[k].label}
      </button>
    );
  };

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-slate-50/90 backdrop-blur dark:border-slate-800 dark:bg-slate-950/90"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="mx-auto flex max-w-3xl items-end px-2">
        {tab('all')}
        {tab('playable')}
        <div className="flex flex-1 justify-center">
          <button
            className="-mt-6 grid size-14 place-items-center rounded-2xl bg-accent-600 text-white shadow-lg ring-4 shadow-accent-900/30 ring-slate-100 transition active:scale-95 dark:bg-accent-500 dark:text-slate-950 dark:ring-slate-950"
            style={{ transform: 'rotate(45deg)' }}
            onClick={onAdd}
            aria-label="Ajouter un jeu"
          >
            <Icon name="plus" className="size-7 -rotate-45" />
          </button>
        </div>
        {tab('wants')}
        {tab('crowdfunding')}
      </div>
    </nav>
  );
}

import { useMemo, useState } from 'react';
import BggAttribution from '../components/BggAttribution';
import BottomNav from '../components/BottomNav';
import FilterBar from '../components/FilterBar';
import GameCard, { GameTile } from '../components/GameCard';
import Header from '../components/Header';
import Icon from '../components/Icon';
import QuickAdd from '../components/QuickAdd';
import Spinner from '../components/Spinner';
import WantedExpansions from '../components/WantedExpansions';
import { wantedOf } from '../lib/levels';
import { isPlayableFilter, isWants, useGames, useSession, type StatusFilter } from '../lib/context';
import PledgeAlerts from '../components/PledgeAlerts';
import { markMoved } from '../lib/pledge';
import { toast } from '../lib/toast';
import { cx } from '../lib/ui';
import { applyFilters } from '../lib/filter';
import { STATUS_LABEL_PLURAL, isPlayable } from '../lib/types';

type SwitchOpt = { key: StatusFilter; label: string; n: number };

/** Sous-filtre de l'onglet « Envies » : tout / wishlist / surveillés */
function WantsSwitch() {
  const { games } = useGames();
  const n = (s: string) => games.filter((g) => g.status === s).length;
  return (
    <SubSwitch
      label="Type d’envie"
      opts={[
        { key: 'wants', label: 'Toutes', n: games.filter((g) => !isPlayable(g.status)).length },
        { key: 'pledged', label: 'Pledgés', n: n('pledged') },
        { key: 'wishlist', label: 'Wishlist', n: n('wishlist') },
        { key: 'watch', label: 'Surveillés', n: n('watch') },
      ]}
    />
  );
}

/** Sous-filtre de l'onglet « Jouables » : tout / à nous / chez les proches */
function PlayableSwitch() {
  const { games } = useGames();
  const nearby = games.filter((g) => g.status === 'nearby').length;
  if (!nearby) return null;
  return (
    <SubSwitch
      label="Où sont les jeux"
      opts={[
        { key: 'playable', label: 'Tous', n: games.filter((g) => isPlayable(g.status)).length },
        { key: 'owned', label: 'À nous', n: games.filter((g) => g.status === 'owned').length },
        { key: 'nearby', label: 'Chez les proches', n: nearby },
      ]}
    />
  );
}

function SubSwitch({ label, opts }: { label: string; opts: SwitchOpt[] }) {
  const { filters, setFilters } = useGames();
  return (
    <div className="flex rounded-xl bg-slate-200/70 p-1 dark:bg-slate-800" role="tablist" aria-label={label}>
      {opts.map((o) => (
        <button
          key={o.key}
          role="tab"
          aria-selected={filters.status === o.key}
          onClick={() => setFilters({ status: o.key })}
          className={cx(
            'flex-1 rounded-lg px-1 py-1.5 text-[13px] font-medium whitespace-nowrap transition',
            filters.status === o.key ? 'bg-slate-50 text-slate-900 shadow-sm dark:bg-slate-950 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400',
          )}
        >
          {o.label} <span className="text-xs opacity-60">{o.n}</span>
        </button>
      ))}
    </div>
  );
}

/** Déménagement : toutes les adresses de pledge passent « à mettre à jour » */
function MovedButton() {
  const { games } = useGames();
  const { family } = useSession();
  const pledged = games.filter((g) => g.status === 'pledged');
  if (!pledged.length) return null;
  return (
    <button
      className="btn-soft self-start text-xs"
      onClick={() => {
        if (!confirm(`Marquer l'adresse des ${pledged.length} pledge(s) comme « à mettre à jour » ? Un rappel s'affichera jusqu'à ce que tu confirmes chacun.`)) return;
        void markMoved(family.id, pledged);
        toast('Adresses à mettre à jour : suis la liste en haut de page');
      }}
    >
      <Icon name="map" className="size-4" /> J’ai déménagé
    </button>
  );
}

export default function ListPage() {
  const { games, loading, error, filters } = useGames();
  const [adding, setAdding] = useState(false);
  const list = useMemo(() => applyFilters(games, filters), [games, filters]);
  const showStatus = filters.status === 'all' || filters.status === 'wants' || filters.status === 'playable';
  const showWanted = (filters.status === 'wishlist' || filters.status === 'wants') && !filters.q;

  return (
    <>
      <Header />
      <main className="mx-auto flex max-w-3xl flex-col gap-3 px-3 pt-3" style={{ paddingBottom: 'calc(6rem + env(safe-area-inset-bottom))' }}>
        <FilterBar />
        <PledgeAlerts />
        {isWants(filters.status) && <WantsSwitch />}
        {isPlayableFilter(filters.status) && <PlayableSwitch />}
        {filters.status === 'pledged' && <MovedButton />}
        {showWanted && <WantedExpansions games={games} />}
        {loading ? (
          <div className="grid place-items-center py-16">
            <Spinner />
          </div>
        ) : error ? (
          <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-400">{error}</p>
        ) : list.length === 0 && !(showWanted && wantedOf(games).length) ? (
          <div className="flex flex-col items-center gap-3 py-16 text-center text-slate-500">
            <p>
              {games.length === 0
                ? 'Ta ludothèque est vide.'
                : filters.status !== 'all' && filters.status !== 'wants' && filters.status !== 'playable' && !games.some((g) => g.status === filters.status)
                  ? `Aucun jeu en « ${STATUS_LABEL_PLURAL[filters.status]} ».`
                  : 'Aucun jeu ne correspond à la recherche.'}
            </p>
            <button className="btn-primary" onClick={() => setAdding(true)}>
              <Icon name="plus" className="size-4" /> Ajouter un jeu
            </button>
          </div>
        ) : filters.view === 'grid' ? (
          <ul className="grid grid-cols-3 gap-x-3 gap-y-4 sm:grid-cols-4 md:grid-cols-5">
            {list.map((g) => (
              <GameTile key={g.id} game={g} showStatus={showStatus} />
            ))}
          </ul>
        ) : (
          <ul className="flex flex-col gap-2">
            {list.map((g) => (
              <GameCard key={g.id} game={g} showStatus={showStatus} />
            ))}
          </ul>
        )}
        {list.length > 0 && <p className="text-center text-xs text-slate-400">{list.length} jeu{list.length > 1 ? 'x' : ''}</p>}
        <BggAttribution />
      </main>

      <BottomNav onAdd={() => setAdding(true)} wantedExpansions={wantedOf(games).length} />

      {adding && <QuickAdd initialStatus={filters.status === 'all' || filters.status === 'playable' ? 'owned' : filters.status === 'wants' ? 'wishlist' : filters.status} onClose={() => setAdding(false)} />}
    </>
  );
}

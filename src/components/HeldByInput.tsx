import { allHolders } from '../lib/filter';
import type { Game } from '../lib/types';
import { cx } from '../lib/ui';

/** « Possédé par » (statut Chez un proche) : saisie libre + raccourcis vers les proches déjà saisis */
export default function HeldByInput({ id, value, onChange, games }: { id: string; value: string; onChange: (v: string) => void; games: Game[] }) {
  const holders = allHolders(games);
  return (
    <div>
      <label className="label" htmlFor={id}>
        Possédé par
      </label>
      <input id={id} className="input" list={`${id}-list`} placeholder="Belle-famille, Parents, Julie…" value={value} onChange={(e) => onChange(e.target.value)} maxLength={60} />
      <datalist id={`${id}-list`}>
        {holders.map((h) => (
          <option key={h} value={h} />
        ))}
      </datalist>
      {holders.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {holders.map((h) => (
            <button
              key={h}
              type="button"
              onClick={() => onChange(h)}
              className={cx('chip px-2.5 py-1 text-xs', value.trim() === h ? 'bg-teal-600 text-white' : 'bg-teal-500/10 text-teal-700 dark:text-teal-300')}
            >
              {h}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

import { useSession } from '../lib/context';
import { SHOP_LABEL, euro, offersOf } from '../lib/deals';
import { updateGame } from '../lib/games';
import { toast } from '../lib/toast';
import type { Game } from '../lib/types';
import { cx } from '../lib/ui';
import Icon from './Icon';

const dayFr = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });

/** Prix relevés chaque jour en boutique (Philibert, BCD Jeux, Ludum, Espritjeu) avec les promos */
export default function DealsPanel({ game }: { game: Game }) {
  const { family } = useSession();
  const offers = offersOf(game);
  const ignored = game.dealsIgnore ?? [];
  const hide = (url: string) => {
    const prev = game.dealsIgnore;
    void updateGame(family.id, game.id, { dealsIgnore: [...ignored, url] });
    toast('Produit masqué : il ne sera plus proposé pour ce jeu', { label: 'Annuler', run: () => void updateGame(family.id, game.id, { dealsIgnore: prev ?? [] }) });
  };
  const promo = offers.some((o) => o.promo && o.inStock !== false);

  return (
    <section className={cx('card flex flex-col gap-2 p-4', promo ? 'border-emerald-500/50' : 'border-slate-500/20')}>
      <h2 className="font-display flex items-center gap-2 text-[15px] font-semibold">
        <Icon name="cart" className={cx('size-5', promo ? 'text-emerald-600 dark:text-emerald-400' : 'text-accent-600 dark:text-accent-400')} />
        Prix en boutique
        {game.deals?.at && <span className="ml-auto text-xs font-normal text-slate-500">relevé le {dayFr(game.deals.at)}</span>}
      </h2>
      {!game.deals ? (
        <p className="text-sm text-slate-500">Prix relevés chaque matin chez Philibert, BCD Jeux, Ludum et Espritjeu : tu seras notifié des promos.</p>
      ) : !offers.length ? (
        <p className="text-sm text-slate-500">Introuvable dans les 4 boutiques sous ce nom (épuisé, ou nommé autrement en boutique).</p>
      ) : (
        <ul className="flex flex-col divide-y divide-slate-200 dark:divide-slate-800">
          {offers.map((o) => (
            <li key={o.url} className={cx('flex items-center gap-2 py-2', o.inStock === false && 'opacity-60')}>
              <a href={o.url} target="_blank" rel="noreferrer noopener" className="flex min-w-0 flex-1 items-center gap-2">
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium">{SHOP_LABEL[o.shop]}</span>
                    {o.promo && (
                      <span className={cx('chip font-bold', o.promo.kind === 'shop' ? 'bg-emerald-600 text-white' : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300')}>
                        {o.promo.kind === 'shop' ? `Promo −${o.promo.pct} %` : `Baisse −${o.promo.pct} %`}
                      </span>
                    )}
                    {o.inStock === false && <span className="chip bg-slate-500/10 text-slate-500">Rupture</span>}
                  </span>
                  <span className="block truncate text-xs text-slate-500">{o.title}</span>
                </span>
                <span className="shrink-0 text-right">
                  <span className={cx('block font-semibold tabular-nums', o.promo && 'text-emerald-700 dark:text-emerald-400')}>{euro(o.price)}</span>
                  {o.promo && <span className="block text-xs text-slate-500 tabular-nums line-through">{euro(o.promo.from)}</span>}
                </span>
                <Icon name="external" className="size-4 shrink-0 text-slate-400" />
              </a>
              <button className="btn-ghost shrink-0 p-1.5 text-slate-400" onClick={() => hide(o.url)} aria-label={`Pas le bon produit chez ${SHOP_LABEL[o.shop]}`} title="Pas le bon produit">
                <Icon name="close" className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {ignored.length > 0 && (
        <button className="self-start text-xs text-slate-500 underline" onClick={() => void updateGame(family.id, game.id, { dealsIgnore: [] })}>
          Réafficher {ignored.length} produit{ignored.length > 1 ? 's' : ''} masqué{ignored.length > 1 ? 's' : ''}
        </button>
      )}
    </section>
  );
}

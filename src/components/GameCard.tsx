import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useSession } from '../lib/context';
import { formatPlayers, formatPrice, isEnriched, relevantPrice } from '../lib/format';
import { setStatus, updateGame } from '../lib/games';
import { LEVEL_STYLE, agoFr, lastPlayed, levelOf, playsCount, today } from '../lib/levels';
import { toast } from '../lib/toast';
import { LEVEL_LABEL, MODE_LABEL, STATUS_LABEL, heldByLabel, isPlayable, type Game } from '../lib/types';
import { STATUS_STYLE, cx } from '../lib/ui';
import { formatPledgeAmount, pledgeAlerts, savePledge } from '../lib/pledge';
import { SHOP_LABEL, bestPromo, euro, offersOf } from '../lib/deals';
import Cover from './Cover';
import { MODE_ICON, STATUS_ICON } from '../lib/icons';
import Icon, { type IconName } from './Icon';
import StarRating from './StarRating';

function useMarkOwned(game: Game) {
  const { family } = useSession();
  return () => {
    const prev = game.status;
    void setStatus(family.id, game.id, 'owned');
    toast(`« ${game.name} » ${prev === 'pledged' ? 'reçu' : 'marqué possédé'}`, { label: 'Annuler', run: () => void setStatus(family.id, game.id, prev) });
  };
}

const coverOf = (g: Game) => (g.customCover ? g.coverUrl : g.thumbUrl || g.coverUrl);
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
const MODE_SHORT = { coop: 'Coop', solo: 'Solo', equipe: 'Équipes', competitif: 'Versus' } as const;

/** joueurs · durée · âge · type de jeu */
function Facts({ game }: { game: Game }) {
  const items: { icon: IconName; text: string; title?: string }[] = [];
  const p = formatPlayers(game).replace(' j.', '');
  if (p) items.push({ icon: 'users', text: p, title: 'Joueurs' });
  if (game.durationMin) items.push({ icon: 'clock', text: `${game.durationMin}′`, title: 'Durée' });
  if (game.ageMin) items.push({ icon: 'sparkle', text: `${game.ageMin}+`, title: 'Âge' });
  if (game.mode) items.push({ icon: MODE_ICON[game.mode], text: MODE_SHORT[game.mode], title: MODE_LABEL[game.mode] });
  if (!items.length) return <span className="text-xs text-slate-400">Infos à venir</span>;
  return (
    <span className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[13px] text-slate-700 dark:text-slate-300">
      {items.map((i) => (
        <span key={i.icon} className="inline-flex items-center gap-1" title={i.title}>
          <Icon name={i.icon} className="size-4 opacity-60" />
          {i.text}
        </span>
      ))}
    </span>
  );
}

/** niveau, note, signaux secondaires (le signal principal est dans le bandeau du bas) */
function Chips({ game, footerShowsLoan }: { game: Game; footerShowsLoan: boolean }) {
  const { level, auto } = levelOf(game);
  const chip = 'chip px-1.5 text-[11px]';
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1.5 empty:hidden">
      {level && (
        <span className={cx(chip, LEVEL_STYLE[level])} title={auto ? 'Déduit de la complexité' : undefined}>
          {LEVEL_LABEL[level]}
        </span>
      )}
      {game.myRating ? <StarRating value={game.myRating} size="sm" /> : null}
      {!isPlayable(game.status) && game.status !== 'pledged' && game.priority === 1 && (
        <span className={cx(chip, 'bg-red-500/10 text-red-700 dark:text-red-300')}>
          <Icon name="torch" className="size-3" />
          Prioritaire
        </span>
      )}
      {game.missingParts?.trim() && !footerShowsLoan && (
        <span className={cx(chip, 'bg-amber-500/15 text-amber-700 dark:text-amber-300')} title={game.missingParts}>
          <Icon name="warning" className="size-3" />
          Incomplet
        </span>
      )}
      {!isEnriched(game) && <span className={cx(chip, 'bg-sky-500/10 text-sky-700 dark:text-sky-300')}>à enrichir</span>}
    </div>
  );
}

type Btn = { icon: IconName; label: string; title?: string; cls?: string; onClick?: () => void; href?: string };
interface Footer {
  tone: string;
  main: ReactNode;
  sub?: ReactNode;
  btn?: Btn;
}

/** Bandeau « prochaine action » : l'info qui compte pour ce jeu + le bouton utile */
function useFooter(game: Game): Footer {
  const { family } = useSession();
  const markOwned = useMarkOwned(game);
  const save = (patch: Partial<Game>, msg: string, undo: Partial<Game>) => {
    void updateGame(family.id, game.id, patch);
    toast(msg, { label: 'Annuler', run: () => void updateGame(family.id, game.id, undo) });
  };
  const bought: Btn = { icon: 'shield', label: game.status === 'pledged' ? 'Reçu' : 'Acheté', title: 'Marquer comme possédé', onClick: markOwned };

  if (game.status === 'pledged') {
    const p = game.pledge ?? {};
    const alert = pledgeAlerts([game])[0];
    const amount = p.amount != null ? formatPledgeAmount(p) : null;
    const delivery = [p.delivery ? `Livraison ${p.delivery}` : 'Livraison inconnue', p.platform, amount].filter(Boolean).join(' · ');
    if (alert) {
      return {
        tone: alert.urgent ? 'bg-red-500/15' : 'bg-red-500/10',
        main: (
          <strong className="text-red-700 dark:text-red-300">
            {alert.reason === 'moved' ? 'Adresse à refaire' : 'Adresse à confirmer'}
            {alert.days != null && alert.days >= 0 ? ` · J-${alert.days}` : alert.days != null ? ' · verrouillée' : ''}
          </strong>
        ),
        sub: [p.delivery ? `Livraison ${p.delivery}` : null, p.platform].filter(Boolean).join(' · ') || undefined,
        btn: p.managerUrl
          ? { icon: 'external', label: 'Mettre à jour', href: p.managerUrl, cls: 'bg-red-600 text-white' }
          : { icon: 'check', label: 'Adresse OK', cls: 'bg-red-600 text-white', onClick: () => void savePledge(family.id, game, { addressOk: true }).then(() => toast('Adresse confirmée', { label: 'Annuler', run: () => void savePledge(family.id, game, { addressOk: p.addressOk }) })) },
      };
    }
    return { tone: 'bg-orange-500/10', main: delivery, btn: bought };
  }

  if (isPlayable(game.status)) {
    const exps = game.expansions ?? [];
    const wanted = exps.filter((e) => e.wanted && !e.owned).length;
    const boxes = exps.length ? `${exps.filter((e) => e.owned).length}/${exps.length} boîtes${wanted ? ` (+${wanted} souhaitée${wanted > 1 ? 's' : ''})` : ''}` : '';
    if (game.status === 'owned' && game.loanedTo?.trim()) {
      return {
        tone: 'bg-gold-400/15',
        main: <strong className="text-gold-600 dark:text-gold-300">Prêté à {game.loanedTo}</strong>,
        sub: game.missingParts?.trim() ? <span className="text-amber-700 dark:text-amber-300">Incomplet : {game.missingParts}</span> : boxes,
        btn: { icon: 'check', label: 'Rendu', title: 'Le jeu est revenu', onClick: () => save({ loanedTo: '' }, `« ${game.name} » rendu`, { loanedTo: game.loanedTo }) },
      };
    }
    const n = playsCount(game);
    const plays = game.plays ?? [];
    const played = n ? `Joué ${agoFr(lastPlayed(game))}` : 'Jamais joué';
    const nearby = game.status === 'nearby';
    return {
      tone: nearby ? 'bg-teal-500/10' : 'bg-slate-500/5',
      main: nearby ? <strong className="text-teal-700 dark:text-teal-300">{heldByLabel(game)}</strong> : played,
      sub: [nearby ? played : '', n ? `${n} partie${n > 1 ? 's' : ''}` : '', boxes].filter(Boolean).join(' · ') || undefined,
      btn: {
        icon: 'plus',
        label: 'Partie',
        title: "Noter une partie aujourd'hui",
        onClick: () => save({ plays: [...plays, { id: newId(), date: today() }] }, `Partie notée (${game.name})`, { plays }),
      },
    };
  }

  // wishlist / à surveiller
  const promo = bestPromo(game);
  if (promo?.promo) {
    return {
      tone: 'bg-emerald-500/10',
      main: (
        <strong className="text-emerald-700 dark:text-emerald-300">
          Promo −{promo.promo.pct} % : {euro(promo.price)}
        </strong>
      ),
      sub: `chez ${SHOP_LABEL[promo.shop]} · au lieu de ${euro(promo.promo.from)}`,
      btn: { icon: 'cart', label: 'Voir', title: promo.title, href: promo.url, cls: 'bg-emerald-600 text-white' },
    };
  }
  const best = offersOf(game)[0];
  if (best) {
    return {
      tone: 'bg-slate-500/5',
      main: (
        <a href={best.url} target="_blank" rel="noreferrer noopener" className="underline-offset-2 hover:underline" title={best.title}>
          {best.inStock === false ? 'En rupture : ' : 'À partir de '}
          <strong className={best.inStock === false ? 'text-slate-500' : undefined}>{euro(best.price)}</strong>
          <span className="text-slate-500"> chez {SHOP_LABEL[best.shop]}</span>
        </a>
      ),
      btn: bought,
    };
  }
  const price = relevantPrice(game);
  return { tone: 'bg-slate-500/5', main: <span className="text-slate-500">{price != null ? `Prix visé ${formatPrice(price)}` : 'Pas encore trouvé en boutique'}</span>, btn: bought };
}

function FooterBar({ game }: { game: Game }) {
  const f = useFooter(game);
  const b = f.btn;
  const cls = cx('btn shrink-0 px-2.5 py-1.5 text-xs', b?.cls ?? 'bg-slate-200/70 text-slate-800 hover:bg-slate-300/70 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700');
  return (
    <div className={cx('flex items-center gap-2 border-t border-slate-200/70 px-3 py-2 text-[13px] leading-snug dark:border-slate-800', f.tone)}>
      <div className="min-w-0 flex-1">
        <div className="truncate">{f.main}</div>
        {f.sub && <div className="truncate text-xs text-slate-500 dark:text-slate-400">{f.sub}</div>}
      </div>
      {b?.href ? (
        <a href={b.href} target="_blank" rel="noreferrer noopener" className={cls} title={b.title}>
          <Icon name={b.icon} className="size-4" />
          {b.label}
        </a>
      ) : b ? (
        <button className={cls} onClick={b.onClick} title={b.title}>
          <Icon name={b.icon} className="size-4" />
          {b.label}
        </button>
      ) : null}
    </div>
  );
}

export default function GameCard({ game, showStatus }: { game: Game; showStatus: boolean }) {
  return (
    <li className="card overflow-hidden">
      <Link to={`/jeu/${game.id}`} className="flex gap-3 p-2.5 transition active:bg-slate-500/5">
        <Cover name={game.name} url={coverOf(game)} className="size-16 shrink-0 rounded-xl text-lg ring-1 ring-slate-900/5 dark:ring-white/5" />
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <h3 className="line-clamp-2 min-w-0 flex-1 leading-snug font-semibold">{game.name}</h3>
            {showStatus && (
              <span className={cx('grid size-6 shrink-0 place-items-center rounded-full', STATUS_STYLE[game.status].active)} title={game.status === 'nearby' ? heldByLabel(game) : STATUS_LABEL[game.status]}>
                <Icon name={STATUS_ICON[game.status]} className="size-3.5" />
              </span>
            )}
          </div>
          <div className="mt-1">
            <Facts game={game} />
          </div>
          <Chips game={game} footerShowsLoan={game.status === 'owned' && !!game.loanedTo?.trim()} />
        </div>
      </Link>
      <FooterBar game={game} />
    </li>
  );
}

export function GameTile({ game, showStatus }: { game: Game; showStatus: boolean }) {
  const { level } = levelOf(game);
  return (
    <li>
      <Link to={`/jeu/${game.id}`} className="group block">
        <div className="relative overflow-hidden rounded-2xl shadow-sm ring-1 ring-slate-900/5 dark:ring-white/5">
          <Cover name={game.name} url={game.coverUrl || game.thumbUrl} className="aspect-square w-full text-3xl transition group-active:scale-[.98]" />
          {showStatus && (
            <span className={cx('absolute top-1.5 left-1.5 grid size-6 place-items-center rounded-full shadow', STATUS_STYLE[game.status].active)} title={game.status === 'nearby' ? heldByLabel(game) : STATUS_LABEL[game.status]}>
              <Icon name={STATUS_ICON[game.status]} className="size-3.5" />
            </span>
          )}
          {game.missingParts?.trim() && (
            <span className="absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-full bg-amber-500 text-white shadow">
              <Icon name="warning" className="size-3.5" />
            </span>
          )}
          {level && <span className={cx('chip absolute bottom-1.5 left-1.5 bg-slate-50/90 text-[10px] dark:bg-slate-900/90', LEVEL_STYLE[level])}>{LEVEL_LABEL[level]}</span>}
        </div>
        <h3 className="mt-1.5 line-clamp-2 text-sm leading-tight font-medium">{game.name}</h3>
        <div className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
          {game.myRating ? <StarRating value={game.myRating} size="sm" /> : <span>{formatPlayers(game) || '—'}</span>}
        </div>
      </Link>
    </li>
  );
}

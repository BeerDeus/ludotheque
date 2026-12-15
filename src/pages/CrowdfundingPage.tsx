import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import BottomNav from '../components/BottomNav';
import Cover from '../components/Cover';
import Header from '../components/Header';
import Icon, { type IconName } from '../components/Icon';
import Markdown from '../components/Markdown';
import Modal from '../components/Modal';
import NotificationsSettings from '../components/NotificationsSettings';
import PledgeBudget from '../components/PledgeBudget';
import { pushState } from '../lib/push';
import QuickAdd from '../components/QuickAdd';
import Spinner from '../components/Spinner';
import {
  FAVORITE_THEMES,
  FIT_LABEL,
  FRENCH,
  GIGA,
  PLATFORM_LABEL,
  PLATFORM_STYLE,
  STATUS_TABS,
  THEME_LABEL,
  cheapestPledge,
  countdown,
  effectiveStatus,
  formatDayFr,
  formatMoney,
  loadHidden,
  loadSeen,
  markSeen,
  saveHidden,
  setCfNote,
  setCfRank,
  fitOf,
  useCampaigns,
  useCfRanks,
  type Campaign,
  type CampaignStatus,
  type Fit,
  type FrenchAvailability,
} from '../lib/crowdfunding';
import { useGames, useSession } from '../lib/context';
import { formatPlayers, normalize } from '../lib/format';
import { addGame, updateGame } from '../lib/games';
import { MODE_ICON } from '../lib/icons';
import { today, wantedOf } from '../lib/levels';
import { toast } from '../lib/toast';
import { MODE_LABEL, isPlayable, type Game } from '../lib/types';
import { cx } from '../lib/ui';

// ---------------------------------------------------------------- styles

/** Niveau d'intérêt : bandeau / pastille + liseré de la carte */
const FIT: Record<Fit, { label: string; short: string; icon: IconName; ribbon: string; ring: string }> = {
  4: {
    label: 'Giga fan',
    short: 'Giga fan',
    icon: 'flame',
    ribbon: 'bg-gradient-to-r from-red-600 via-orange-500 to-gold-400 text-white shadow-md shadow-red-600/40',
    ring: 'ring-2 ring-orange-500 shadow-xl shadow-red-600/25 dark:ring-orange-400',
  },
  3: {
    label: 'Coup de cœur probable',
    short: 'Coup de cœur',
    icon: 'crown',
    ribbon: 'bg-gradient-to-r from-gold-400 to-gold-600 text-slate-950 shadow-md shadow-gold-600/30',
    ring: 'ring-2 ring-gold-400 shadow-lg shadow-gold-500/20 dark:ring-gold-500',
  },
  2: { label: 'Bon candidat', short: 'Bon candidat', icon: 'sparkle', ribbon: 'bg-accent-600 text-white shadow-md dark:bg-accent-500 dark:text-slate-950', ring: 'ring-1 ring-accent-500/40' },
  1: { label: 'À surveiller', short: 'À surveiller', icon: 'spyglass', ribbon: 'bg-slate-600 text-white dark:bg-slate-700', ring: '' },
};

const FR_BADGE: Record<FrenchAvailability, { text: string; cls: string }> = {
  yes: { text: 'VF', cls: 'bg-emerald-600 text-white' },
  later: { text: 'VF annoncée', cls: 'bg-sky-600 text-white' },
  unknown: { text: 'VF ?', cls: 'bg-slate-900/80 text-amber-300' },
  no: { text: 'VO', cls: 'bg-red-600 text-white' },
};

/** identifiant de campagne indépendant de la langue de l'URL (/en/, /fr/…) */
const slugOf = (url: string) => url.replace(/[?#].*$/, '').replace(/\/+$/, '').split('/').slice(-2).join('/').toLowerCase();
const hasFrench = (c: Campaign) => c.french === 'yes' || c.french === 'later';
/** Image de la campagne reprise comme jaquette du jeu suivi (customCover : l'autofill BGG ne la remplace pas) */
const coverOf = (c: Campaign) => (c.image ? { coverUrl: c.image, customCover: true } : {});

const dayFr = (s: string) => new Date(`${s}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });

function sortCampaigns(list: Campaign[], tab: CampaignStatus, fit: (c: Campaign) => Fit | undefined) {
  const key = (c: Campaign) => (tab === 'upcoming' ? c.startsAt : c.endsAt) ?? '9999';
  const byDate = (a: Campaign, b: Campaign) => (tab === 'ended' ? key(b).localeCompare(key(a)) : key(a).localeCompare(key(b)));
  // rang le plus haut d'abord (Giga fan, coups de cœur…), puis par date (fin / lancement le plus proche)
  return [...list].sort((a, b) => (fit(b) ?? 0) - (fit(a) ?? 0) || byDate(a, b));
}

function notesFor(c: Campaign) {
  const p = cheapestPledge(c);
  return [
    `**Crowdfunding ${PLATFORM_LABEL[c.platform]}**${c.endsAt ? ` — fin le ${formatDayFr(c.endsAt)}` : ''}`,
    p ? `Pledge d'entrée : ${p.name} — ${formatMoney(p.price, p.currency)}` : null,
    `VF : ${FRENCH[c.french].label}${c.frenchNote ? ` (${c.frenchNote})` : ''}`,
    c.delivery ? `Livraison estimée : ${c.delivery}` : null,
    '',
    c.summary,
    c.exclusives ? `\n**Exclusivités campagne**\n\n${c.exclusives}` : null,
  ]
    .filter((x): x is string => typeof x === 'string')
    .join('\n');
}

// ---------------------------------------------------------------- petits éléments

function CampaignImage({ c, className }: { c: Campaign; className: string }) {
  return c.image ? <img src={c.image} alt="" loading="lazy" className={cx('bg-slate-200 object-cover dark:bg-slate-800', className)} /> : <Cover name={c.name} className={className} />;
}

function FrBadge({ c, small }: { c: Campaign; small?: boolean }) {
  const b = FR_BADGE[c.french] ?? FR_BADGE.unknown;
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-full font-bold shadow-sm', small ? 'px-1.5 py-px text-[10px]' : 'px-2.5 py-0.5 text-[12px]', b.cls)} title={FRENCH[c.french]?.label}>
      <Icon name="flag" className={small ? 'size-3' : 'size-3.5'} />
      {b.text}
    </span>
  );
}

function Countdown({ c, small }: { c: Campaign; small?: boolean }) {
  const cd = countdown(c);
  if (!cd) return null;
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 rounded-full font-bold',
        small ? 'px-1.5 py-px text-[10px]' : 'px-2.5 py-0.5 text-[12px] shadow-sm',
        cd.urgent ? 'animate-pulse bg-red-600 text-white' : small ? 'bg-slate-500/10 text-slate-700 dark:text-slate-200' : 'bg-slate-50/95 text-slate-900 dark:bg-slate-900/95 dark:text-slate-100',
      )}
    >
      <Icon name="clock" className={small ? 'size-3' : 'size-3.5'} />
      {cd.text}
    </span>
  );
}

function Price({ c, small }: { c: Campaign; small?: boolean }) {
  const p = cheapestPledge(c);
  if (!p) return null;
  return small ? (
    <span className="text-sm font-bold whitespace-nowrap text-accent-700 dark:text-accent-300">dès {formatMoney(p.price, p.currency)}</span>
  ) : (
    <div className="shrink-0 text-right">
      <span className="block text-[10px] tracking-wide text-slate-500 uppercase">dès</span>
      <span className="font-display text-lg leading-none font-bold text-accent-700 dark:text-accent-300">{formatMoney(p.price, p.currency)}</span>
    </div>
  );
}

function Facts({ c }: { c: Campaign }) {
  const players = formatPlayers({ playersMin: c.playersMin ?? 0, playersMax: c.playersMax ?? 0 });
  const fav = c.theme && FAVORITE_THEMES.includes(c.theme);
  return (
    <div className="flex flex-wrap items-center gap-1">
      {c.theme && (
        <span className={cx('chip', fav ? 'bg-gold-400/25 text-gold-600 dark:text-gold-300' : 'bg-slate-500/10 text-slate-500')}>
          <Icon name={fav ? 'swords' : 'map'} className="size-3.5" />
          {THEME_LABEL[c.theme]}
        </span>
      )}
      {c.mode && (
        <span className="chip bg-slate-500/10 text-slate-600 dark:text-slate-300">
          <Icon name={MODE_ICON[c.mode]} className="size-3.5" />
          {MODE_LABEL[c.mode]}
        </span>
      )}
      {players && (
        <span className="chip bg-slate-500/10 text-slate-600 dark:text-slate-300">
          <Icon name="users" className="size-3.5" />
          {players}
        </span>
      )}
      {!!c.durationMin && (
        <span className="chip bg-slate-500/10 text-slate-600 dark:text-slate-300">
          <Icon name="clock" className="size-3.5" />
          {c.durationMin}′
        </span>
      )}
      {c.exclusives && (
        <span className="chip bg-amber-500/20 font-semibold text-amber-800 dark:text-amber-300">
          <Icon name="warning" className="size-3.5" />
          Exclusivités
        </span>
      )}
    </div>
  );
}

function Funding({ c }: { c: Campaign }) {
  if (c.funded == null && c.backers == null && !c.raised) return null;
  return (
    <div className="flex flex-col gap-1">
      {c.funded != null && (
        <div className="h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800" title={`${c.funded} % financé`}>
          <div className={cx('h-full rounded-full', c.funded >= 100 ? 'bg-emerald-500' : 'bg-accent-500')} style={{ width: `${Math.min(100, c.funded)}%` }} />
        </div>
      )}
      <p className="flex flex-wrap gap-x-3 text-[12px] text-slate-600 dark:text-slate-300">
        {c.raised && <strong className="text-slate-900 tabular-nums dark:text-slate-100">{c.raised}</strong>}
        {c.funded != null && <span className="tabular-nums">{c.funded.toLocaleString('fr-FR')} %</span>}
        {c.backers != null && <span>{c.backers.toLocaleString('fr-FR')} contributeurs</span>}
      </p>
    </div>
  );
}

/** Suivre = ajouter aux envies (surveillés) */
function useFollow(c: Campaign, fit?: Fit) {
  const { family } = useSession();
  const navigate = useNavigate();
  return () => {
    const entry = cheapestPledge(c);
    const eur = entry && (entry.currency ?? 'EUR') === 'EUR' ? entry.price : undefined;
    const { id, done } = addGame(family.id, {
      name: c.name,
      status: 'watch',
      url: c.url,
      shop: PLATFORM_LABEL[c.platform],
      tags: ['crowdfunding'],
      priority: (fit ?? 0) >= 3 ? 1 : 2,
      priceTarget: eur,
      playersMin: c.playersMin ?? 0,
      playersMax: c.playersMax ?? 0,
      durationMin: c.durationMin ?? 0,
      ageMin: c.ageMin,
      mode: c.mode,
      notes: notesFor(c),
      ...coverOf(c),
    });
    void done.catch((e: Error) => toast(`Erreur : ${e.message}`));
    toast(`« ${c.name} » ajouté aux envies`, { label: 'Voir', run: () => navigate(`/jeu/${id}`) });
  };
}

/** « J'ai pledgé » : passe le jeu suivi en Pledgé (ou le crée) avec le suivi du pledge pré-rempli */
function usePledged(c: Campaign, followed?: Game) {
  const { family } = useSession();
  const navigate = useNavigate();
  return () => {
    const entry = cheapestPledge(c);
    const raw = prompt(`Montant pledgé pour « ${c.name} » (${entry?.currency ?? 'EUR'}) :`, entry ? String(entry.price) : '');
    if (raw === null) return;
    const amount = raw.trim() === '' ? undefined : Number(raw.replace(',', '.'));
    const pledge = {
      platform: PLATFORM_LABEL[c.platform],
      amount: Number.isFinite(amount) ? amount : undefined,
      currency: entry?.currency && entry.currency !== 'EUR' ? entry.currency : undefined,
      pledgedAt: today(),
      delivery: c.delivery,
    };
    let id = followed?.id;
    if (followed) void updateGame(family.id, followed.id, { status: 'pledged', pledge: { ...(followed.pledge ?? {}), ...pledge }, ...(followed.customCover ? {} : coverOf(c)) });
    else {
      const r = addGame(family.id, {
        name: c.name,
        status: 'pledged',
        url: c.url,
        shop: PLATFORM_LABEL[c.platform],
        tags: ['crowdfunding'],
        playersMin: c.playersMin ?? 0,
        playersMax: c.playersMax ?? 0,
        durationMin: c.durationMin ?? 0,
        ageMin: c.ageMin,
        mode: c.mode,
        notes: notesFor(c),
        ...coverOf(c),
        pledge,
      });
      id = r.id;
      void r.done.catch((e: Error) => toast(`Erreur : ${e.message}`));
    }
    toast(`« ${c.name} » : pledge enregistré. Pense à la date de verrouillage des adresses`, { label: 'Voir', run: () => navigate(`/jeu/${id}`) });
  };
}

function Actions({ c, fit, followed, children }: { c: Campaign; fit?: Fit; followed?: Game; children?: ReactNode }) {
  const follow = useFollow(c, fit);
  return (
    <div className="flex items-center gap-1.5">
      <a href={c.url} target="_blank" rel="noreferrer noopener" className="btn-primary flex-1" onClick={(e) => e.stopPropagation()}>
        <Icon name="external" className="size-4" /> Campagne
      </a>
      {followed ? (
        <Link to={`/jeu/${followed.id}`} className={cx('btn-soft flex-1', followed.status === 'pledged' && 'bg-orange-500/15 text-orange-800 dark:text-orange-300')} onClick={(e) => e.stopPropagation()}>
          <Icon name={followed.status === 'pledged' ? 'parcel' : 'check'} className="size-4" /> {followed.status === 'pledged' ? 'Pledgé' : 'Suivi'}
        </Link>
      ) : (
        <button
          className="btn-soft flex-1"
          onClick={(e) => {
            e.stopPropagation();
            follow();
          }}
        >
          <Icon name="spyglass" className="size-4" /> Suivre
        </button>
      )}
      {children}
    </div>
  );
}

// ---------------------------------------------------------------- cartes

interface CardProps {
  c: Campaign;
  /** rang effectif (famille, sinon Claude) */
  fit?: Fit;
  followed?: Game;
  hidden: boolean;
  isNew: boolean;
  onOpen: () => void;
}

/** Coup de cœur : grande carte avec image */
function FeaturedCard({ c, fit: rank, followed, hidden, isNew, onOpen }: CardProps) {
  const fit = FIT[rank ?? 3];
  return (
    <li className={cx('card overflow-hidden', fit.ring, hidden && 'opacity-60')}>
      <button className="block w-full text-left" onClick={onOpen} aria-label={`Détails de ${c.name}`}>
        <div className="relative">
          <CampaignImage c={c} className="aspect-[16/9] w-full text-4xl" />
          <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-2">
            <span className={cx('inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] font-bold tracking-wide uppercase', fit.ribbon)}>
              <Icon name={fit.icon} className="size-4" />
              {fit.label}
            </span>
            {isNew && <span className="rounded-lg bg-accent-600 px-2 py-1 text-[11px] font-bold text-white uppercase shadow dark:bg-accent-500 dark:text-slate-950">Nouveau</span>}
          </div>
          <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-end gap-1.5 bg-gradient-to-t from-black/70 to-transparent p-2 pt-8">
            <span className={cx('chip bg-slate-50/95 shadow-sm dark:bg-slate-900/95', PLATFORM_STYLE[c.platform])}>{PLATFORM_LABEL[c.platform]}</span>
            <FrBadge c={c} />
            <span className="ml-auto">
              <Countdown c={c} />
            </span>
          </div>
        </div>
        <div className="flex flex-col gap-2 p-3 pb-2">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <h3 className="font-display text-[17px] leading-snug font-semibold">{c.name}</h3>
              {c.publisher && <p className="text-xs text-slate-500">{c.publisher}</p>}
            </div>
            <Price c={c} />
          </div>
          <Facts c={c} />
          <Funding c={c} />
          {rank === GIGA && <LastChange c={c} />}
          <div className="line-clamp-3 text-sm text-slate-700 dark:text-slate-300">
            <Markdown>{c.summary}</Markdown>
          </div>
        </div>
      </button>
      <div className="px-3 pb-3">
        <Actions c={c} fit={rank} followed={followed}>
          <button className="btn-ghost px-2.5" onClick={onOpen} aria-label="Détails">
            <Icon name="info" className="size-5" />
          </button>
        </Actions>
      </div>
    </li>
  );
}

/** Autres : ligne compacte (vignette + infos clés), le reste dans le panneau de détails */
function CompactCard({ c, fit: rank, hidden, isNew, onOpen }: CardProps) {
  const fit = rank ? FIT[rank] : null;
  return (
    <li className={cx('card overflow-hidden', fit?.ring, hidden && 'opacity-60')}>
      <button className="flex w-full items-stretch gap-3 p-2 text-left active:scale-[.99]" onClick={onOpen}>
        <div className="relative w-32 shrink-0 self-start">
          <CampaignImage c={c} className="aspect-[16/9] w-full rounded-lg text-lg" />
          <span className="absolute bottom-1 left-1">
            <FrBadge c={c} small />
          </span>
          {isNew && <span className="absolute top-1 left-1 rounded bg-accent-600 px-1 text-[9px] font-bold text-white uppercase dark:bg-accent-500 dark:text-slate-950">Nouveau</span>}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {fit && (
            <span className={cx('inline-flex w-fit items-center gap-1 rounded-md px-1.5 py-px text-[10px] font-bold tracking-wide uppercase', fit.ribbon)}>
              <Icon name={fit.icon} className="size-3" />
              {fit.short}
            </span>
          )}
          <h3 className="line-clamp-2 text-[15px] leading-snug font-semibold">{c.name}</h3>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Countdown c={c} small />
            <Price c={c} small />
            {c.theme && <span className={cx('text-[11px]', c.theme && FAVORITE_THEMES.includes(c.theme) ? 'text-gold-600 dark:text-gold-300' : 'text-slate-500')}>{THEME_LABEL[c.theme]}</span>}
            {c.exclusives && <Icon name="warning" className="size-3.5 text-amber-600" title="Exclusivités de campagne" />}
          </div>
          {c.funded != null && (
            <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div className={cx('h-full rounded-full', c.funded >= 100 ? 'bg-emerald-500' : 'bg-accent-500')} style={{ width: `${Math.min(100, c.funded)}%` }} />
            </div>
          )}
        </div>
        <Icon name="down" className="size-4 shrink-0 -rotate-90 self-center text-slate-400" />
      </button>
    </li>
  );
}

// ---------------------------------------------------------------- panneau de détails

function DetailSheet({
  c,
  rank,
  mine,
  note,
  followed,
  hidden,
  onToggleHidden,
  onClose,
}: {
  c: Campaign;
  rank?: Fit;
  mine: boolean;
  note?: string;
  followed?: Game;
  hidden: boolean;
  onToggleHidden: () => void;
  onClose: () => void;
}) {
  const fit = rank ? FIT[rank] : null;
  const fr = FRENCH[c.french] ?? FRENCH.unknown;
  return (
    <Modal title={c.name} onClose={onClose}>
      <div className="-mx-4 -mt-4 mb-3">
        <div className="relative">
          <CampaignImage c={c} className="aspect-[16/9] w-full text-4xl" />
          {fit && (
            <span className={cx('absolute top-2 left-2 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] font-bold tracking-wide uppercase', fit.ribbon)}>
              <Icon name={fit.icon} className="size-4" />
              {fit.label}
            </span>
          )}
          <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-end gap-1.5 bg-gradient-to-t from-black/70 to-transparent p-2 pt-8">
            <span className={cx('chip bg-slate-50/95 shadow-sm dark:bg-slate-900/95', PLATFORM_STYLE[c.platform])}>{PLATFORM_LABEL[c.platform]}</span>
            <FrBadge c={c} />
            <span className="ml-auto">
              <Countdown c={c} />
            </span>
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-3 text-sm">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            {c.publisher && <p className="text-xs text-slate-500">{c.publisher}</p>}
            {!!c.similarTo?.length && (
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Dans l’esprit de <strong className="text-slate-800 dark:text-slate-200">{c.similarTo.join(', ')}</strong>
              </p>
            )}
          </div>
          <Price c={c} />
        </div>
        <Facts c={c} />
        <Funding c={c} />
        <Actions c={c} fit={rank} followed={followed} />
        {followed?.status !== 'pledged' && (c.status === 'live' || c.status === 'late') && <PledgedButton c={c} followed={followed} />}
        <RankPicker key={`${c.id}:${note ?? ""}`} c={c} rank={rank} mine={mine} note={note} followed={followed} />
        <LastChange c={c} />
        <Markdown>{c.summary}</Markdown>
        {c.why && (
          <section className="rounded-xl bg-gold-400/10 p-2.5">
            <span className="label text-gold-600 dark:text-gold-300">Pourquoi ça peut te plaire</span>
            <Markdown>{c.why}</Markdown>
          </section>
        )}
        {c.exclusives && (
          <section className="rounded-xl bg-amber-500/10 p-2.5">
            <span className="label flex items-center gap-1 text-amber-700 dark:text-amber-300">
              <Icon name="warning" className="size-3.5" /> Exclusif à la campagne
            </span>
            <Markdown>{c.exclusives}</Markdown>
          </section>
        )}
        {!!c.pledges?.length && (
          <section>
            <span className="label">Pledges</span>
            <ul className="flex flex-col divide-y divide-slate-200 dark:divide-slate-800">
              {c.pledges.map((p) => (
                <li key={p.name} className="flex items-baseline gap-2 py-1.5">
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{p.name}</span>
                    {p.note && <span className="block text-xs text-slate-500">{p.note}</span>}
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums">{formatMoney(p.price, p.currency)}</span>
                </li>
              ))}
            </ul>
            {c.shipping && <p className="mt-1 text-xs text-slate-500">Frais de port : {c.shipping}</p>}
          </section>
        )}
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[13px]">
          <dt className="text-slate-500">Version FR</dt>
          <dd>
            {fr.label}
            {c.frenchNote && <span className="block text-xs text-slate-500">{c.frenchNote}</span>}
          </dd>
          {c.startsAt && (
            <>
              <dt className="text-slate-500">Début</dt>
              <dd>{formatDayFr(c.startsAt)}</dd>
            </>
          )}
          {c.endsAt && (
            <>
              <dt className="text-slate-500">Fin</dt>
              <dd>{formatDayFr(c.endsAt)}</dd>
            </>
          )}
          {c.delivery && (
            <>
              <dt className="text-slate-500">Livraison</dt>
              <dd>{c.delivery}</dd>
            </>
          )}
          {c.bggId && (
            <>
              <dt className="text-slate-500">BGG</dt>
              <dd>
                <a href={`https://boardgamegeek.com/boardgame/${c.bggId}`} target="_blank" rel="noreferrer noopener" className="underline">
                  Fiche BoardGameGeek
                </a>
              </dd>
            </>
          )}
        </dl>
        {c.verified && (
          <section className="rounded-xl bg-emerald-500/10 p-2.5 text-[13px]">
            <span className="label flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
              <Icon name="check" className="size-3.5" /> Vérifié par Claude le {dayFr(c.verified.at)}
            </span>
            <ul className="flex flex-col gap-0.5">
              {c.verified.checks.map((x) => (
                <li key={x} className="flex gap-1.5">
                  <Icon name="check" className="mt-0.5 size-3.5 shrink-0 text-emerald-600" />
                  {x}
                </li>
              ))}
              {c.verified.unverified?.map((x) => (
                <li key={x} className="flex gap-1.5 text-slate-500">
                  <Icon name="info" className="mt-0.5 size-3.5 shrink-0 text-amber-500" />À confirmer : {x}
                </li>
              ))}
            </ul>
          </section>
        )}
        {!!c.sources?.length && (
          <p className="text-xs text-slate-500">
            Sources :
            {c.sources.map((s, i) => (
              <a key={s} href={s} target="_blank" rel="noreferrer noopener" className="ml-1.5 underline">
                [{i + 1}]
              </a>
            ))}
          </p>
        )}
        <button className="btn-ghost text-slate-500" onClick={onToggleHidden}>
          <Icon name={hidden ? 'sparkle' : 'close'} className="size-4" />
          {hidden ? 'Réafficher dans la liste' : 'Pas intéressé : masquer'}
        </button>
      </div>
    </Modal>
  );
}

/** Ce qui a changé dans la fiche lors de la dernière veille */
function LastChange({ c }: { c: Campaign }) {
  if (!c.lastChange?.fields.length) return null;
  return (
    <p className="flex items-start gap-1.5 rounded-lg bg-sky-500/10 px-2 py-1 text-[12px] text-sky-800 dark:text-sky-300">
      <Icon name="scroll" className="mt-px size-3.5 shrink-0" />
      <span>
        Mis à jour le {dayFr(c.lastChange.at)} : {c.lastChange.fields.join(', ')}
      </span>
    </p>
  );
}

const RANKS: Fit[] = [1, 2, 3, 4];

/** Rang choisi par la famille (remplace celui de Claude) */
function RankPicker({ c, rank, mine, note, followed }: { c: Campaign; rank?: Fit; mine: boolean; note?: string; followed?: Game }) {
  const { family } = useSession();
  const [draft, setDraft] = useState(note ?? '');
  const saveNote = () => {
    if (draft.trim() !== (note ?? '')) void setCfNote(family.id, c.id, draft).catch((e: Error) => toast(`Erreur : ${e.message}`));
  };
  const follow = useFollow(c, GIGA);
  const pick = (f: Fit) => {
    // re-toucher le rang choisi = revenir à celui de Claude
    const next = mine && rank === f ? null : f;
    void setCfRank(family.id, c, next).catch((e: Error) => toast(`Erreur : ${e.message}`));
    if (next !== GIGA) return;
    // Giga fan : suivi automatique, priorité haute
    if (!followed) follow();
    else if (!isPlayable(followed.status) && followed.status !== 'pledged' && followed.priority !== 1) void updateGame(family.id, followed.id, { priority: 1 });
    toast(`🔥 « ${c.name} » en Giga fan : notifications de lancement, actualités et fin de campagne`);
  };
  return (
    <section className="flex flex-col gap-1.5">
      <span className="label">Ton rang</span>
      <div className="grid grid-cols-4 gap-1" role="radiogroup" aria-label="Ton rang">
        {RANKS.map((f) => {
          const on = rank === f;
          return (
            <button
              key={f}
              role="radio"
              aria-checked={on}
              onClick={() => pick(f)}
              className={cx(
                'flex flex-col items-center gap-0.5 rounded-xl px-1 py-1.5 text-[11px] leading-tight font-semibold transition active:scale-95',
                on ? FIT[f].ribbon : 'bg-slate-200/70 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
              )}
            >
              <Icon name={FIT[f].icon} className="size-4" />
              {FIT[f].short}
            </button>
          );
        })}
      </div>
      <p className="text-xs text-slate-500">
        {mine ? (
          <>
            Choisi par toi{c.fit ? ` · Claude : ${FIT_LABEL[c.fit]}` : ''}.{' '}
            <button className="underline" onClick={() => void setCfRank(family.id, c, null)}>
              Revenir au rang de Claude
            </button>
          </>
        ) : (
          'Rang donné par Claude : touche un rang pour le remplacer.'
        )}
      </p>
      {mine && (
        <label className="flex flex-col gap-1">
          <span className="text-xs text-slate-600 dark:text-slate-300">
            Pourquoi ce rang ? <span className="text-slate-400">Pris en compte par les prochaines veilles.</span>
          </span>
          <textarea
            className="input min-h-16 text-sm"
            rows={2}
            maxLength={500}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={saveNote}
            autoFocus={rank === GIGA && !note}
            placeholder={rank === GIGA ? 'ex. Fan de l’univers Diablo + jeu coop' : rank === 1 ? 'ex. Trop proche de ce que j’ai déjà' : 'ex. J’adore les campagnes narratives'}
          />
        </label>
      )}
      {rank === GIGA && (
        <p className="rounded-lg bg-orange-500/10 px-2 py-1.5 text-xs text-orange-800 dark:text-orange-300">
          <strong>Giga fan</strong> : épinglé en haut, et notifié du lancement (date annoncée, veille, jour J), de chaque actualité de l’éditeur, de la fin de
          campagne (J-14, J-7, J-3, J-1, 6 h avant — sauf si déjà pledgé) et des changements de fiche.
        </p>
      )}
    </section>
  );
}

function PledgedButton({ c, followed }: { c: Campaign; followed?: Game }) {
  const pledged = usePledged(c, followed);
  return (
    <button className="btn w-full border border-orange-500/40 bg-orange-500/10 text-orange-800 hover:bg-orange-500/20 dark:text-orange-300" onClick={pledged}>
      <Icon name="parcel" className="size-4" /> J’ai pledgé : suivre la livraison
    </button>
  );
}

// ---------------------------------------------------------------- page

const Toggle = ({ on, onClick, icon, children }: { on: boolean; onClick: () => void; icon: IconName; children: ReactNode }) => (
  <button
    onClick={onClick}
    aria-pressed={on}
    className={cx(
      'chip shrink-0 px-2.5 py-1 text-xs',
      on ? 'bg-slate-800 text-white dark:bg-slate-100 dark:text-slate-900' : 'bg-slate-200/70 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
    )}
  >
    <Icon name={icon} className="size-3.5" />
    {children}
  </button>
);

const LS_PREFS = 'ludo.cf.prefs';
const loadPrefs = (): { favOnly: boolean; frOnly: boolean } => {
  try {
    return { favOnly: false, frOnly: false, ...JSON.parse(localStorage.getItem(LS_PREFS) ?? '{}') };
  } catch {
    return { favOnly: false, frOnly: false };
  }
};

export default function CrowdfundingPage() {
  const { games } = useGames();
  const { campaigns, meta, loading, error } = useCampaigns();
  const { family } = useSession();
  const ranks = useCfRanks(family.id);
  const fit = (c: Campaign) => fitOf(c, ranks);
  const [hidden, setHidden] = useState<string[]>(loadHidden);
  const [showHidden, setShowHidden] = useState(false);
  const [seenBefore] = useState(loadSeen);
  const [tab, setTab] = useState<CampaignStatus>('live');
  const [prefs, setPrefs] = useState(loadPrefs);
  // fiche ouverte = paramètre ?c= : le bouton retour ferme la fiche au lieu de quitter la page
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const openId = params.get('c');
  const openSheet = (id: string) => setParams({ c: id }, { state: { sheet: true } });
  const closeSheet = () => {
    if ((location.state as { sheet?: boolean } | null)?.sheet) navigate(-1);
    else setParams({}, { replace: true });
  };
  const [adding, setAdding] = useState(false);
  const [about, setAbout] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [askNotif, setAskNotif] = useState(false);
  useEffect(() => {
    if (localStorage.getItem('ludo.cf.notifAsked')) return;
    void pushState().then((st) => setAskNotif(st === 'off' || st === 'ios-install'));
  }, [notifOpen]);
  const dismissNotif = () => {
    setAskNotif(false);
    try {
      localStorage.setItem('ludo.cf.notifAsked', '1');
    } catch {
      /* stockage indisponible */
    }
  };

  useEffect(() => {
    markSeen();
  }, []);

  // jeux déjà suivis / pledgés : reprennent l'image de la campagne (sauf image choisie par l'utilisateur)
  useEffect(() => {
    for (const c of campaigns) {
      if (!c.image) continue;
      const g = games.find((x) => (x.url && slugOf(x.url) === slugOf(c.url)) || normalize(x.name) === normalize(c.name));
      if (g && !isPlayable(g.status) && !g.customCover && g.coverUrl !== c.image) void updateGame(family.id, g.id, coverOf(c));
    }
  }, [campaigns, games, family.id]);

  const setPref = (p: Partial<typeof prefs>) => {
    const next = { ...prefs, ...p };
    setPrefs(next);
    try {
      localStorage.setItem(LS_PREFS, JSON.stringify(next));
    } catch {
      /* stockage indisponible */
    }
  };

  const keep = (c: Campaign) => (!prefs.favOnly || (fit(c) ?? 0) >= 3) && (!prefs.frOnly || hasFrench(c));
  // Giga fan : épinglés en haut quel que soit l'onglet (tant que la campagne n'est pas terminée)
  const pinned = (c: Campaign) => fit(c) === GIGA && effectiveStatus(c) !== 'ended';
  const byTab = useMemo(() => {
    const m: Record<CampaignStatus, Campaign[]> = { live: [], upcoming: [], late: [], ended: [] };
    for (const c of campaigns) m[effectiveStatus(c)].push(c);
    return m;
  }, [campaigns]);

  // onglet par défaut : le premier non vide
  const activeTab = byTab[tab].length || !campaigns.length ? tab : (STATUS_TABS.find((t) => byTab[t.key].length)?.key ?? tab);
  const all = sortCampaigns(byTab[activeTab], activeTab, fit).filter((c) => keep(c) && !pinned(c));
  const visible = all.filter((c) => showHidden || !hidden.includes(c.id));
  const hiddenCount = all.filter((c) => hidden.includes(c.id)).length;
  const giga = campaigns.filter(pinned).sort((a, b) => (effectiveStatus(a) === 'live' ? 0 : 1) - (effectiveStatus(b) === 'live' ? 0 : 1) || (a.endsAt ?? a.startsAt ?? '9999').localeCompare(b.endsAt ?? b.startsAt ?? '9999'));
  const featured = visible.filter((c) => (fit(c) ?? 0) >= 3);
  const others = visible.filter((c) => (fit(c) ?? 0) < 3);
  const favorites = campaigns.filter((c) => (fit(c) ?? 0) >= 3 && effectiveStatus(c) !== 'ended').length;
  const opened = campaigns.find((c) => c.id === openId);

  const followedOf = (c: Campaign) => games.find((g) => (g.url && slugOf(g.url) === slugOf(c.url)) || normalize(g.name) === normalize(c.name));
  const toggleHidden = (id: string) => {
    const next = hidden.includes(id) ? hidden.filter((x) => x !== id) : [...hidden, id];
    setHidden(next);
    saveHidden(next);
  };
  const isNew = (c: Campaign) => !!seenBefore && (c.addedAt?.toMillis() ?? 0) > seenBefore;
  const scanned = meta?.scannedAt?.toDate();
  const cardProps = (c: Campaign): CardProps => ({ c, fit: fit(c), followed: followedOf(c), hidden: hidden.includes(c.id), isNew: isNew(c), onOpen: () => openSheet(c.id) });

  return (
    <>
      <Header title="Crowdfunding" />
      <main className="mx-auto flex max-w-3xl flex-col gap-3 px-3" style={{ paddingBottom: 'calc(6rem + env(safe-area-inset-bottom))' }}>
        {/* barre collante : résumé, onglets, filtres */}
        <div className="sticky z-20 -mx-3 flex flex-col gap-2 bg-slate-100/90 px-3 pt-3 pb-2 backdrop-blur dark:bg-slate-950/90" style={{ top: 'calc(3.5rem + env(safe-area-inset-top))' }}>
          <button className="flex items-center gap-2 text-left text-xs text-slate-600 dark:text-slate-400" onClick={() => setAbout((a) => !a)} aria-expanded={about}>
            <Icon name="chest" className="size-4 shrink-0 text-accent-600 dark:text-accent-400" />
            <span className="min-w-0 flex-1 truncate">
              {scanned ? `Veille du ${scanned.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}` : 'Pas encore de veille'}
              {meta?.lastDiff && (meta.lastDiff.added.length > 0 || meta.lastDiff.removed.length > 0) && (
                <>
                  {' · '}
                  <span title={[meta.lastDiff.added.length ? `Ajoutés : ${meta.lastDiff.added.join(', ')}` : '', meta.lastDiff.removed.length ? `Retirés : ${meta.lastDiff.removed.join(', ')}` : ''].filter(Boolean).join('\n')}>
                    <strong className="text-emerald-700 dark:text-emerald-400">+{meta.lastDiff.added.length}</strong> / −{meta.lastDiff.removed.length}
                  </span>
                </>
              )}
              {' · '}
              {campaigns.length} campagnes
              {favorites > 0 && (
                <>
                  {' · '}
                  <strong className="text-gold-600 dark:text-gold-300">
                    {favorites} coup{favorites > 1 ? 's' : ''} de cœur
                  </strong>
                </>
              )}
            </span>
            <Icon name="info" className="size-4 shrink-0" />
          </button>
          {about && (
            <div className="card p-3 text-xs text-slate-600 dark:text-slate-300">
              <p>
                Sélection faite par Claude dans l’esprit de <strong>{(meta?.criteria?.length ? meta.criteria : ['Destinies', 'Aeon’s End', 'Gloomhaven']).join(', ')}</strong>. Le
                badge <strong>Exclusivités</strong> signale ce qui risque d’être introuvable après la campagne.
              </p>
              {meta?.lastDiff && (meta.lastDiff.added.length > 0 || meta.lastDiff.removed.length > 0) && (
                <p className="mt-1">
                  {meta.lastDiff.added.length > 0 && (
                    <>
                      <strong>Ajoutés</strong> : {meta.lastDiff.added.join(', ')}.{' '}
                    </>
                  )}
                  {meta.lastDiff.removed.length > 0 && (
                    <>
                      <strong>Retirés</strong> : {meta.lastDiff.removed.join(', ')}.
                    </>
                  )}
                </p>
              )}
              {meta?.note && <p className="mt-1">{meta.note}</p>}
              {meta?.platforms?.length ? <p className="mt-1 text-slate-500">Sources : {meta.platforms.join(', ')}</p> : null}
            </div>
          )}
          <div className="flex rounded-xl bg-slate-200/70 p-1 dark:bg-slate-800" role="tablist">
            {STATUS_TABS.map((t) => (
              <button
                key={t.key}
                role="tab"
                aria-selected={activeTab === t.key}
                onClick={() => setTab(t.key)}
                disabled={!byTab[t.key].length}
                className={cx(
                  'flex-1 rounded-lg px-1 py-1.5 text-[13px] font-medium whitespace-nowrap transition disabled:opacity-40',
                  activeTab === t.key ? 'bg-slate-50 text-slate-900 shadow-sm dark:bg-slate-950 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400',
                )}
              >
                {t.label} <span className="text-xs opacity-60">{byTab[t.key].length}</span>
              </button>
            ))}
          </div>
          <div className="no-scrollbar -mx-3 flex gap-1.5 overflow-x-auto px-3">
            <Toggle on={prefs.favOnly} onClick={() => setPref({ favOnly: !prefs.favOnly })} icon="crown">
              Coups de cœur
            </Toggle>
            <Toggle on={prefs.frOnly} onClick={() => setPref({ frOnly: !prefs.frOnly })} icon="flag">
              VF dispo ou annoncée
            </Toggle>
            {hiddenCount > 0 && (
              <Toggle on={showHidden} onClick={() => setShowHidden((s) => !s)} icon="close">
                Masquées ({hiddenCount})
              </Toggle>
            )}
          </div>
        </div>

        {askNotif && (
          <div className="flex items-center gap-2 rounded-2xl border border-accent-500/30 bg-accent-500/10 p-2.5 text-sm">
            <Icon name="candle" className="size-5 shrink-0 text-accent-600 dark:text-accent-400" />
            <span className="min-w-0 flex-1">Être prévenu des lancements et actualités de tes Giga fan, de la fin des coups de cœur, et des annonces d’adresse de tes pledges ?</span>
            <button className="btn-primary shrink-0 px-2.5 py-1.5 text-xs" onClick={() => setNotifOpen(true)}>
              Activer
            </button>
            <button className="btn-ghost shrink-0 p-1.5" onClick={dismissNotif} aria-label="Plus tard">
              <Icon name="close" className="size-4" />
            </button>
          </div>
        )}

        <PledgeBudget games={games} campaigns={campaigns} compact />

        {!loading && giga.length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className="font-display flex items-center gap-1.5 text-sm font-semibold text-orange-700 dark:text-orange-300">
              <Icon name="flame" className="size-4" /> Giga fan
            </h2>
            <ul className="flex flex-col gap-4">
              {giga.map((c) => (
                <FeaturedCard key={c.id} {...cardProps(c)} />
              ))}
            </ul>
            {visible.length > 0 && <h2 className="font-display mt-2 text-sm font-semibold text-slate-500">{STATUS_TABS.find((t) => t.key === activeTab)?.label}</h2>}
          </section>
        )}

        {loading ? (
          <div className="grid place-items-center py-16">
            <Spinner />
          </div>
        ) : error ? (
          <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-400">{error}</p>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-12 text-center text-sm text-slate-500">
            <p>{campaigns.length ? 'Rien ici avec ces filtres.' : 'Aucune campagne pour l’instant : demande une veille à Claude.'}</p>
            {(prefs.favOnly || prefs.frOnly) && (
              <button className="btn-soft" onClick={() => setPref({ favOnly: false, frOnly: false })}>
                Retirer les filtres
              </button>
            )}
          </div>
        ) : (
          <>
            {featured.length > 0 && (
              <ul className="flex flex-col gap-4">
                {featured.map((c) => (
                  <FeaturedCard key={c.id} {...cardProps(c)} />
                ))}
              </ul>
            )}
            {others.length > 0 && (
              <>
                {featured.length > 0 && <h2 className="font-display mt-2 text-sm font-semibold text-slate-500">Aussi à regarder</h2>}
                <ul className="flex flex-col gap-2">
                  {others.map((c) => (
                    <CompactCard key={c.id} {...cardProps(c)} />
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </main>

      {opened && (
        <DetailSheet
          c={opened}
          rank={fit(opened)}
          mine={opened.id in ranks}
          note={ranks[opened.id]?.note}
          followed={followedOf(opened)}
          hidden={hidden.includes(opened.id)}
          onToggleHidden={() => toggleHidden(opened.id)}
          onClose={closeSheet}
        />
      )}
      {notifOpen && <NotificationsSettings onClose={() => setNotifOpen(false)} />}
      <BottomNav onAdd={() => setAdding(true)} wantedExpansions={wantedOf(games).length} />
      {adding && <QuickAdd initialStatus="watch" onClose={() => setAdding(false)} />}
    </>
  );
}

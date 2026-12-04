import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import Cover from '../components/Cover';
import Header from '../components/Header';
import Icon from '../components/Icon';
import Markdown from '../components/Markdown';
import Spinner from '../components/Spinner';
import {
  FRENCH,
  PLATFORM_LABEL,
  PLATFORM_STYLE,
  SOURCE_LABEL,
  STATUS_TABS,
  ago,
  cheapestPledge,
  countdown,
  effectiveStatus,
  formatDayFr,
  formatMoney,
  loadHidden,
  loadSeen,
  markSeen,
  saveHidden,
  useCampaigns,
  type Campaign,
  type CampaignStatus,
  type RadarItem,
} from '../lib/crowdfunding';
import { useGames, useSession } from '../lib/context';
import { formatPlayers, normalize } from '../lib/format';
import { addGame } from '../lib/games';
import { MODE_ICON } from '../lib/icons';
import { toast } from '../lib/toast';
import { MODE_LABEL, type Game } from '../lib/types';
import { cx } from '../lib/ui';

const FIT: Record<number, { label: string; cls: string }> = {
  3: { label: 'Coup de cœur probable', cls: 'bg-gold-400/25 text-gold-600 dark:text-gold-300' },
  2: { label: 'Bon candidat', cls: 'bg-accent-500/15 text-accent-700 dark:text-accent-300' },
  1: { label: 'À surveiller', cls: 'bg-slate-500/10 text-slate-600 dark:text-slate-300' },
};

function sortCampaigns(list: Campaign[], tab: CampaignStatus) {
  const key = (c: Campaign) => (tab === 'upcoming' ? c.startsAt : c.endsAt) ?? '9999';
  return [...list].sort((a, b) => (tab === 'ended' ? key(b).localeCompare(key(a)) : key(a).localeCompare(key(b))) || (b.fit ?? 0) - (a.fit ?? 0));
}

function notesFor(c: Campaign) {
  const p = cheapestPledge(c);
  return [
    `**Crowdfunding ${PLATFORM_LABEL[c.platform]}**${c.endsAt ? ` — fin le ${formatDayFr(c.endsAt)}` : ''}`,
    p ? `Pledge d'entrée : ${p.name} — ${formatMoney(p.price, p.currency)}` : null,
    `VF : ${FRENCH[c.french].label}${c.frenchNote ? ` (${c.frenchNote})` : ''}`,
    c.delivery && `Livraison estimée : ${c.delivery}`,
    '',
    c.summary,
    c.exclusives && `\n**Exclusivités campagne**\n\n${c.exclusives}`,
  ]
    .filter((x): x is string => typeof x === 'string')
    .join('\n');
}

/** Bloc « données vérifiées » : jauge de financement + source + langues BGG */
function Verified({ c }: { c: Campaign }) {
  const l = c.live;
  const fr = c.bgg?.frenchVersions ?? [];
  const currency = l?.currency ?? c.pledges?.find((p) => p.currency)?.currency;
  if (!l && !c.bgg && !c.liveError) {
    return <p className="text-[11px] text-slate-400">Infos de campagne non vérifiées automatiquement (page pas encore publique).</p>;
  }
  return (
    <div className="flex flex-col gap-1.5 rounded-xl bg-slate-500/5 p-2.5">
      {l && (l.raised != null || l.backers != null) && (
        <>
          {l.percent != null && (
            <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800" title={`${l.percent} % financé`}>
              <div className={cx('h-full rounded-full', l.percent >= 100 ? 'bg-emerald-500' : 'bg-accent-500')} style={{ width: `${Math.min(100, l.percent)}%` }} />
            </div>
          )}
          <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-[13px]">
            {l.raised != null && <strong className="tabular-nums">{currency ? formatMoney(l.raised, currency) : l.raised.toLocaleString('fr-FR')}</strong>}
            {l.percent != null && <span className="tabular-nums text-slate-600 dark:text-slate-300">{l.percent.toLocaleString('fr-FR')} %</span>}
            {l.backers != null && <span className="text-slate-600 dark:text-slate-300">{l.backers.toLocaleString('fr-FR')} contributeurs</span>}
            {l.followers != null && <span className="text-slate-500">{l.followers.toLocaleString('fr-FR')} abonnés</span>}
          </p>
        </>
      )}
      {fr.length > 0 && (
        <p className="flex items-start gap-1 text-xs text-emerald-700 dark:text-emerald-300">
          <Icon name="flag" className="mt-px size-3.5 shrink-0" />
          <span>
            BGG référence une version française :{' '}
            {fr.map((v) => [v.name, v.publisher && `(${v.publisher}${v.year ? `, ${v.year}` : ''})`].filter(Boolean).join(' ')).join(' · ')}
          </span>
        </p>
      )}
      {c.bgg && !fr.length && !!c.bgg.languages?.length && (
        <p className="text-xs text-slate-500">Langues sur BGG : {c.bgg.languages.join(', ')} — pas de version française référencée.</p>
      )}
      <p className="flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500">
        {l && (
          <span className="inline-flex items-center gap-0.5 text-emerald-700 dark:text-emerald-400">
            <Icon name="check" className="size-3" /> Vérifié sur {SOURCE_LABEL[l.source]} {ago(l.checkedAt)}
          </span>
        )}
        {c.bgg && (
          <a href={`https://boardgamegeek.com/boardgame/${c.bgg.bggId}`} target="_blank" rel="noreferrer noopener" className="underline">
            BGG{c.bgg.complexity ? ` · poids ${c.bgg.complexity}` : ''}
            {c.bgg.rating && (c.bgg.usersRated ?? 0) >= 30 ? ` · ${c.bgg.rating}/10` : ''}
          </a>
        )}
        {c.liveError && <span className="text-amber-600 dark:text-amber-400">⚠ {c.liveError}</span>}
      </p>
    </div>
  );
}

function RadarList({ items }: { items: RadarItem[] }) {
  const [open, setOpen] = useState(false);
  if (!items.length) return null;
  return (
    <section className="card p-3">
      <button className="flex w-full items-center gap-2 text-left" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Icon name="spyglass" className="size-5 text-accent-600 dark:text-accent-400" />
        <span className="font-display flex-1 text-[15px] font-semibold">Radar Gamefound</span>
        <span className="chip bg-slate-500/10 text-slate-600 dark:text-slate-300">{items.length}</span>
        <Icon name={open ? 'up' : 'down'} className="size-4" />
      </button>
      <p className="mt-1 text-xs text-slate-500">Repérées automatiquement par mots-clés dans les campagnes Gamefound (données officielles), pas encore triées par Claude.</p>
      {open && (
        <ul className="mt-2 flex flex-col divide-y divide-slate-200 dark:divide-slate-800">
          {items.map((r) => {
            const cd = countdown({ id: r.url, name: r.title, platform: 'gamefound', url: r.url, status: r.state, startsAt: r.startsAt, endsAt: r.endsAt, summary: '', french: 'unknown' });
            return (
              <li key={r.url}>
                <a href={r.url} target="_blank" rel="noreferrer noopener" className="flex items-start gap-3 py-2">
                  {r.imageUrl ? (
                    <img src={r.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" className="aspect-[16/9] w-24 shrink-0 rounded-lg object-cover" />
                  ) : (
                    <Cover name={r.title} className="aspect-[16/9] w-24 shrink-0 rounded-lg text-sm" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm leading-snug font-medium">{r.title}</span>
                    <span className="block text-[11px] text-slate-500">
                      {[r.creator, cd?.text, r.percent != null && `${r.percent} %`, r.followers != null && `${r.followers.toLocaleString('fr-FR')} abonnés`].filter(Boolean).join(' · ')}
                    </span>
                    <span className="mt-0.5 flex flex-wrap gap-1">
                      {r.tags.map((t) => (
                        <span key={t} className="chip bg-accent-500/10 text-[10px] text-accent-700 dark:text-accent-300">
                          {t}
                        </span>
                      ))}
                    </span>
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function CampaignCard({
  c,
  followed,
  hidden,
  isNew,
  onToggleHidden,
}: {
  c: Campaign;
  followed?: Game;
  hidden: boolean;
  isNew: boolean;
  onToggleHidden: () => void;
}) {
  const { family } = useSession();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const cd = countdown(c);
  const entry = cheapestPledge(c);
  const fr = FRENCH[c.french] ?? FRENCH.unknown;
  const fit = c.fit ? FIT[c.fit] : null;
  const players = formatPlayers({ playersMin: c.playersMin ?? 0, playersMax: c.playersMax ?? 0 });

  const follow = () => {
    const eur = entry && (entry.currency ?? 'EUR') === 'EUR' ? entry.price : undefined;
    const { id, done } = addGame(family.id, {
      name: c.name,
      status: 'watch',
      url: c.url,
      shop: PLATFORM_LABEL[c.platform],
      tags: ['crowdfunding'],
      priority: c.fit === 3 ? 1 : 2,
      priceTarget: eur,
      playersMin: c.playersMin ?? 0,
      playersMax: c.playersMax ?? 0,
      durationMin: c.durationMin ?? 0,
      ageMin: c.ageMin,
      mode: c.mode,
      notes: notesFor(c),
    });
    void done.catch((e: Error) => toast(`Erreur : ${e.message}`));
    toast(`« ${c.name} » ajouté aux surveillés`, { label: 'Voir', run: () => navigate(`/jeu/${id}`) });
  };

  return (
    <li className={cx('card overflow-hidden', hidden && 'opacity-60')}>
      <div className="relative">
        {c.image ? (
          <img src={c.image} alt="" loading="lazy" className="aspect-[16/9] w-full bg-slate-200 object-cover dark:bg-slate-800" />
        ) : (
          <Cover name={c.name} className="aspect-[16/9] w-full text-4xl" />
        )}
        <div className="absolute inset-x-2 top-2 flex flex-wrap items-start gap-1">
          <span className={cx('chip bg-slate-50/95 shadow-sm dark:bg-slate-900/95', PLATFORM_STYLE[c.platform])}>{PLATFORM_LABEL[c.platform]}</span>
          {isNew && <span className="chip bg-accent-600 text-white shadow-sm dark:bg-accent-500 dark:text-slate-950">Nouveau</span>}
          {cd && (
            <span
              className={cx(
                'chip ml-auto shadow-sm',
                cd.urgent ? 'animate-pulse bg-red-600 text-white' : 'bg-slate-50/95 text-slate-800 dark:bg-slate-900/95 dark:text-slate-100',
              )}
            >
              <Icon name="clock" className="size-3.5" />
              {cd.text}
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-2 p-3">
        <div>
          <h3 className="font-display text-[17px] leading-snug font-semibold">{c.name}</h3>
          {c.publisher && <p className="text-xs text-slate-500">{c.publisher}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {fit && (
            <span className={cx('chip', fit.cls)}>
              <Icon name="crown" className="size-3.5" />
              {fit.label}
            </span>
          )}
          <span className={cx('chip', fr.cls)} title={c.frenchNote}>
            <Icon name="flag" className="size-3.5" />
            {fr.label}
          </span>
          {entry && (
            <span className="chip bg-slate-500/10 text-slate-700 dark:text-slate-200">
              <Icon name="cart" className="size-3.5" />
              dès {formatMoney(entry.price, entry.currency)}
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
          {c.mode && (
            <span className="chip bg-slate-500/10 text-slate-600 dark:text-slate-300">
              <Icon name={MODE_ICON[c.mode]} className="size-3.5" />
              {MODE_LABEL[c.mode]}
            </span>
          )}
        </div>

        {!!c.similarTo?.length && (
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Dans l’esprit de <strong className="font-semibold text-slate-800 dark:text-slate-200">{c.similarTo.join(', ')}</strong>
          </p>
        )}

        <Verified c={c} />

        <div className={cx(!open && 'line-clamp-4')}>
          <Markdown>{c.summary}</Markdown>
        </div>

        {open && (
          <div className="flex flex-col gap-3 border-t border-slate-200 pt-3 text-sm dark:border-slate-800">
            {c.why && (
              <section>
                <span className="label">Pourquoi ça peut te plaire</span>
                <Markdown>{c.why}</Markdown>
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
            {c.exclusives && (
              <section className="rounded-xl bg-amber-500/10 p-2.5">
                <span className="label flex items-center gap-1 text-amber-700 dark:text-amber-300">
                  <Icon name="warning" className="size-3.5" /> Exclusif à la campagne
                </span>
                <Markdown>{c.exclusives}</Markdown>
              </section>
            )}
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
              {c.frenchNote && (
                <>
                  <dt className="text-slate-500">Version FR</dt>
                  <dd>{c.frenchNote}</dd>
                </>
              )}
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
              {!c.live && (c.funded != null || c.backers != null || c.raised) && (
                <>
                  <dt className="text-slate-500">Financement</dt>
                  <dd>
                    {[c.raised, c.funded != null && `${c.funded} %`, c.backers != null && `${c.backers.toLocaleString('fr-FR')} contributeurs`]
                      .filter(Boolean)
                      .join(' · ')}
                  </dd>
                </>
              )}
            </dl>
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
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <a href={c.url} target="_blank" rel="noreferrer noopener" className="btn-primary">
            <Icon name="external" className="size-4" /> Campagne
          </a>
          {followed ? (
            <Link to={`/jeu/${followed.id}`} className="btn-soft">
              <Icon name="check" className="size-4" /> Suivi
            </Link>
          ) : (
            <button className="btn-soft" onClick={follow} title="Ajouter aux jeux surveillés">
              <Icon name="spyglass" className="size-4" /> Suivre
            </button>
          )}
          <button className="btn-ghost ml-auto px-2.5" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {open ? 'Moins' : 'Détails'}
            <Icon name={open ? 'up' : 'down'} className="size-4" />
          </button>
          <button className="btn-ghost p-2" onClick={onToggleHidden} title={hidden ? 'Réafficher' : 'Pas intéressé : masquer'} aria-label={hidden ? 'Réafficher' : 'Masquer'}>
            <Icon name={hidden ? 'sparkle' : 'close'} className="size-4" />
          </button>
        </div>
      </div>
    </li>
  );
}

export default function CrowdfundingPage() {
  const navigate = useNavigate();
  const { games } = useGames();
  const { campaigns, meta, loading, error } = useCampaigns();
  const [hidden, setHidden] = useState<string[]>(loadHidden);
  const [showHidden, setShowHidden] = useState(false);
  const [seenBefore] = useState(loadSeen);
  const [tab, setTab] = useState<CampaignStatus>('live');

  useEffect(() => {
    markSeen();
  }, []);

  const byTab = useMemo(() => {
    const m: Record<CampaignStatus, Campaign[]> = { live: [], upcoming: [], late: [], ended: [] };
    for (const c of campaigns) m[effectiveStatus(c)].push(c);
    return m;
  }, [campaigns]);

  // onglet par défaut : le premier non vide
  const activeTab = byTab[tab].length || !campaigns.length ? tab : (STATUS_TABS.find((t) => byTab[t.key].length)?.key ?? tab);
  const all = sortCampaigns(byTab[activeTab], activeTab);
  const visible = all.filter((c) => showHidden || !hidden.includes(c.id));
  const hiddenCount = all.length - all.filter((c) => !hidden.includes(c.id)).length;

  const followedOf = (c: Campaign) => games.find((g) => (g.url && g.url === c.url) || normalize(g.name) === normalize(c.name));
  const toggleHidden = (id: string) => {
    const next = hidden.includes(id) ? hidden.filter((x) => x !== id) : [...hidden, id];
    setHidden(next);
    saveHidden(next);
  };

  const back = (
    <button className="btn-ghost p-2" onClick={() => navigate('/')} aria-label="Retour">
      <Icon name="back" />
    </button>
  );

  const scanned = meta?.scannedAt?.toDate();

  return (
    <>
      <Header left={back} title="Crowdfunding" right={<span />} />
      <main className="mx-auto flex max-w-3xl flex-col gap-3 px-3 pt-3 pb-16">
        <section className="card flex gap-3 p-3 text-sm">
          <Icon name="chest" className="mt-0.5 size-6 shrink-0 text-accent-600 dark:text-accent-400" />
          <div className="min-w-0">
            <p>
              Campagnes repérées dans l’esprit de{' '}
              <strong>{(meta?.criteria?.length ? meta.criteria : ['Destinies', 'Aeon’s End', 'Gloomhaven']).join(', ')}</strong>. Les extensions
              exclusives deviennent souvent introuvables ensuite : regarde le bloc « Exclusif ».
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {scanned
                ? `Dernière veille : ${scanned.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}`
                : 'Pas encore de veille.'}
              {meta?.platforms?.length ? ` · ${meta.platforms.join(', ')}` : ''}
            </p>
            {meta?.refreshedAt && (
              <p className="mt-0.5 flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
                <Icon name="check" className="size-3.5" /> Chiffres et dates vérifiés sur les plateformes {ago(meta.refreshedAt.toDate())}
              </p>
            )}
            {meta?.note && <p className="mt-1 text-xs text-slate-500">{meta.note}</p>}
          </div>
        </section>

        <div className="no-scrollbar -mx-3 flex gap-1.5 overflow-x-auto px-3" role="tablist">
          {STATUS_TABS.map((t) => (
            <button
              key={t.key}
              role="tab"
              aria-selected={activeTab === t.key}
              onClick={() => setTab(t.key)}
              className={cx(
                'chip shrink-0 px-3 py-1.5 text-sm',
                activeTab === t.key ? 'bg-accent-600 text-white dark:bg-accent-500 dark:text-slate-950' : 'bg-slate-200/70 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
              )}
            >
              {t.label}
              <span className="opacity-70">{byTab[t.key].length}</span>
            </button>
          ))}
        </div>

        {loading ? (
          <div className="grid place-items-center py-16">
            <Spinner />
          </div>
        ) : error ? (
          <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-400">{error}</p>
        ) : visible.length === 0 ? (
          <p className="py-12 text-center text-sm text-slate-500">
            {campaigns.length ? 'Rien dans cette catégorie.' : 'Aucune campagne pour l’instant : demande une veille à Claude.'}
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {visible.map((c) => (
              <CampaignCard
                key={c.id}
                c={c}
                followed={followedOf(c)}
                hidden={hidden.includes(c.id)}
                isNew={!!seenBefore && (c.addedAt?.toMillis() ?? 0) > seenBefore}
                onToggleHidden={() => toggleHidden(c.id)}
              />
            ))}
          </ul>
        )}

        {activeTab !== 'ended' && <RadarList items={(meta?.radar ?? []).filter((r) => (activeTab === 'upcoming' ? r.state === 'upcoming' : r.state !== 'upcoming'))} />}

        {hiddenCount > 0 && (
          <button className="btn-ghost mx-auto text-xs" onClick={() => setShowHidden((s) => !s)}>
            {showHidden ? 'Cacher les campagnes masquées' : `Afficher les campagnes masquées (${hiddenCount})`}
          </button>
        )}
      </main>
    </>
  );
}

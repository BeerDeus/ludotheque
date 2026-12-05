import { useSession } from '../lib/context';
import { daysUntil, downloadLockIcs, formatPledgeAmount, LOCK_WARN_DAYS, pledgeTotal, savePledge } from '../lib/pledge';
import { today } from '../lib/levels';
import { setStatus, updateGame } from '../lib/games';
import { toast } from '../lib/toast';
import type { Game } from '../lib/types';
import { cx } from '../lib/ui';
import { EditableField } from './Editable';
import Icon from './Icon';

const toNum = (s: string) => (s === '' ? undefined : Number(s.replace(',', '.')));
const isDay = (s: string) => s === '' || /^\d{4}-\d{2}-\d{2}$/.test(s);
const dayFr = (d?: string) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '');

/** Suivi d'un pledge : montant, livraison, verrouillage des adresses (rappel), réception */
export default function PledgePanel({ game }: { game: Game }) {
  const { family } = useSession();
  const p = game.pledge ?? {};
  const save = (patch: Parameters<typeof savePledge>[2]) => void savePledge(family.id, game, patch).catch((e: Error) => toast(`Erreur : ${e.message}`));
  const days = daysUntil(p.addressLock);
  const lockWarn = p.addressOk !== true && days != null && days <= LOCK_WARN_DAYS;

  const received = () => {
    const prev = game.status;
    void setStatus(family.id, game.id, 'owned');
    void savePledge(family.id, game, { receivedAt: today() });
    if (p.amount != null && game.priceBought == null && (p.currency ?? 'EUR') === 'EUR') void updateGame(family.id, game.id, { priceBought: pledgeTotal(p) });
    toast(`« ${game.name} » reçu : ajouté aux possédés`, {
      label: 'Annuler',
      run: () => {
        void setStatus(family.id, game.id, prev);
        void savePledge(family.id, game, { receivedAt: undefined });
      },
    });
  };

  return (
    <section className="card flex flex-col gap-3 border-orange-500/40 p-4">
      <h2 className="font-display flex items-center gap-2 text-[15px] font-semibold">
        <Icon name="parcel" className="size-5 text-orange-600 dark:text-orange-400" />
        Mon pledge
      </h2>

      <div
        className={cx(
          'flex items-start gap-2 rounded-xl p-2.5 text-sm',
          p.addressOk === true ? 'bg-emerald-500/10' : lockWarn || p.addressOk === false ? 'bg-red-500/10' : 'bg-orange-500/10',
        )}
      >
        <Icon name={p.addressOk === true ? 'check' : 'warning'} className={cx('mt-0.5 size-5 shrink-0', p.addressOk === true ? 'text-emerald-600' : 'text-orange-600')} />
        <div className="min-w-0 flex-1">
          <p className="font-medium">
            {p.addressOk === true
              ? 'Adresse de livraison à jour'
              : p.addressOk === false
                ? 'Adresse à mettre à jour (déménagement)'
                : 'Adresse de livraison non confirmée'}
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {p.addressLock
              ? `Verrouillage des adresses : ${dayFr(p.addressLock)}${days != null ? (days >= 0 ? ` (dans ${days} j)` : ' (passé)') : ''}`
              : 'Note la date de verrouillage des adresses dès qu’elle est annoncée (updates de la campagne) : rappel 30 jours avant.'}
          </p>
        </div>
        <label className="flex shrink-0 items-center gap-1.5 text-xs font-medium">
          <input type="checkbox" className="size-4 accent-emerald-600" checked={p.addressOk === true} onChange={(e) => save({ addressOk: e.target.checked ? true : false })} />
          À jour
        </label>
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        <EditableField label="Montant" kind="decimal" value={p.amount != null ? String(p.amount) : ''} display={formatPledgeAmount(p)} onSave={(v) => save({ amount: toNum(v) })} />
        <EditableField
          label="Frais de port"
          kind="decimal"
          value={p.shipping != null ? String(p.shipping) : ''}
          display={p.shipping != null ? formatPledgeAmount({ amount: p.shipping, currency: p.currency }) : ''}
          placeholder="payés au pledge manager"
          onSave={(v) => save({ shipping: toNum(v) })}
        />
        <EditableField label="Devise" value={p.currency ?? ''} placeholder="EUR" onSave={(v) => save({ currency: v.toUpperCase().slice(0, 3) || undefined })} />
        <EditableField label="Plateforme" value={p.platform ?? ''} placeholder="Kickstarter, Gamefound…" onSave={(v) => save({ platform: v })} />
        <EditableField label="Livraison estimée" value={p.delivery ?? ''} placeholder="ex. 2027-12" onSave={(v) => save({ delivery: v })} />
        <EditableField
          label="Verrouillage adresses"
          value={p.addressLock ?? ''}
          display={dayFr(p.addressLock)}
          placeholder="AAAA-MM-JJ"
          onSave={(v) => (isDay(v) ? save({ addressLock: v }) : toast('Date au format AAAA-MM-JJ'))}
        />
        <EditableField label="Pledgé le" value={p.pledgedAt ?? ''} display={dayFr(p.pledgedAt)} placeholder="AAAA-MM-JJ" onSave={(v) => (isDay(v) ? save({ pledgedAt: v }) : toast('Date au format AAAA-MM-JJ'))} />
        <div className="col-span-2">
          <EditableField
            label="Pledge manager (lien)"
            kind="url"
            value={p.managerUrl ?? ''}
            display={<span className="text-accent-600 dark:text-accent-400">{p.managerUrl}</span>}
            placeholder="Lien vers « mon pledge » (Gamefound, BackerKit…)"
            onSave={(v) => save({ managerUrl: v })}
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {(p.managerUrl || game.url) && (
          <a href={p.managerUrl || game.url} target="_blank" rel="noreferrer noopener" className="btn-soft">
            <Icon name="external" className="size-4" /> {p.managerUrl ? 'Pledge manager' : 'Campagne'}
          </a>
        )}
        {p.addressLock && (
          <button className="btn-soft" onClick={() => downloadLockIcs(game)} title="Ajoute un événement avec rappels 7 jours et 1 jour avant">
            <Icon name="calendar" className="size-4" /> Rappel calendrier
          </button>
        )}
        <button className="btn-primary ml-auto" onClick={received}>
          <Icon name="shield" className="size-4" /> Reçu !
        </button>
      </div>
    </section>
  );
}

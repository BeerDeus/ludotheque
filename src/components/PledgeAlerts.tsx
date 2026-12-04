import { Link } from 'react-router';
import { useGames, useSession } from '../lib/context';
import { pledgeAlerts, savePledge } from '../lib/pledge';
import { toast } from '../lib/toast';
import { cx } from '../lib/ui';
import Icon from './Icon';

const when = (days: number | null) =>
  days == null ? '' : days < 0 ? `verrouillé depuis ${-days} j` : days === 0 ? 'verrouillage aujourd’hui' : `verrouillage dans ${days} j`;

/** Rappel « adresse de livraison » des pledges (verrouillage proche ou déménagement) */
export default function PledgeAlerts() {
  const { games } = useGames();
  const { family } = useSession();
  const alerts = pledgeAlerts(games);
  if (!alerts.length) return null;
  const urgent = alerts.some((a) => a.urgent);
  return (
    <section className={cx('rounded-2xl border p-3', urgent ? 'border-red-500/40 bg-red-500/10' : 'border-orange-500/40 bg-orange-500/10')}>
      <h2 className={cx('mb-2 flex items-center gap-2 text-sm font-semibold', urgent ? 'text-red-700 dark:text-red-300' : 'text-orange-800 dark:text-orange-300')}>
        <Icon name="warning" className="size-5" />
        Adresse de livraison à vérifier ({alerts.length})
      </h2>
      <ul className="flex flex-col gap-2">
        {alerts.map(({ game, days, urgent: u, reason }) => {
          const link = game.pledge?.managerUrl || game.url;
          return (
            <li key={game.id} className="flex items-center gap-2 text-sm">
              <Link to={`/jeu/${game.id}`} className="min-w-0 flex-1">
                <span className="block truncate font-medium">{game.name}</span>
                <span className={cx('block text-xs', u ? 'font-semibold text-red-700 dark:text-red-300' : 'text-slate-600 dark:text-slate-400')}>
                  {[reason === 'moved' ? 'à mettre à jour (déménagement)' : 'adresse non confirmée', when(days)].filter(Boolean).join(' · ')}
                </span>
              </Link>
              {link && (
                <a href={link} target="_blank" rel="noreferrer noopener" className="btn-soft shrink-0 px-2.5 py-1.5 text-xs" title="Ouvrir le pledge manager">
                  <Icon name="external" className="size-3.5" /> Ouvrir
                </a>
              )}
              <button
                className="btn-primary shrink-0 px-2.5 py-1.5 text-xs"
                onClick={() => {
                  void savePledge(family.id, game, { addressOk: true });
                  toast(`Adresse confirmée pour « ${game.name} »`, { label: 'Annuler', run: () => void savePledge(family.id, game, { addressOk: game.pledge?.addressOk }) });
                }}
              >
                <Icon name="check" className="size-3.5" /> À jour
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

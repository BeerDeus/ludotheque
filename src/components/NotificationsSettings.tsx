import { useEffect, useState } from 'react';
import { useSession } from '../lib/context';
import { disablePush, enablePush, pushState, testPush, type PushState } from '../lib/push';
import { toast } from '../lib/toast';
import Icon from './Icon';
import Modal from './Modal';

const ALERTS = [
  'Fin de campagne d’un coup de cœur ou d’un jeu suivi : J-7, J-3 et J-1',
  'Pledges : nouvelle actualité de la campagne, annonce probable du verrouillage des adresses',
  'Pledges : verrouillage des adresses dans 30, 7 et 1 jour(s) si l’adresse n’est pas confirmée',
  'Date de fin d’une campagne suivie modifiée sur la plateforme',
];

export default function NotificationsSettings({ onClose }: { onClose: () => void }) {
  const { user, family } = useSession();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void pushState().then(setState);
  }, []);

  const run = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast(ok);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
      setState(await pushState());
    }
  };

  return (
    <Modal title="Notifications" onClose={onClose}>
      <div className="flex flex-col gap-4 text-sm">
        <ul className="flex flex-col gap-1.5">
          {ALERTS.map((a) => (
            <li key={a} className="flex gap-2">
              <Icon name="check" className="mt-0.5 size-4 shrink-0 text-accent-600" />
              {a}
            </li>
          ))}
        </ul>
        <p className="text-xs text-slate-500">Vérification automatique toutes les heures. Les alertes de pledge concernent ta famille ; les coups de cœur, tout le monde.</p>

        {state === 'ios-install' && (
          <p className="rounded-xl bg-amber-500/10 p-3 text-amber-800 dark:text-amber-300">
            Sur iPhone / iPad : ouvre la Ludothèque depuis l’écran d’accueil (Partager → « Sur l’écran d’accueil »), puis reviens ici.
          </p>
        )}
        {state === 'unsupported' && <p className="rounded-xl bg-slate-500/10 p-3">Ce navigateur ne gère pas les notifications push.</p>}
        {state === 'denied' && (
          <p className="rounded-xl bg-red-500/10 p-3 text-red-700 dark:text-red-300">Notifications bloquées : autorise-les dans les réglages du site / de l’appli, puis réessaie.</p>
        )}

        {state === 'on' ? (
          <div className="flex flex-wrap gap-2">
            <span className="chip bg-emerald-500/15 px-3 py-1.5 text-sm text-emerald-700 dark:text-emerald-300">
              <Icon name="check" className="size-4" /> Activées sur cet appareil
            </span>
            <button className="btn-soft" disabled={busy} onClick={() => void run(testPush, 'Notification de test envoyée')}>
              Tester
            </button>
            <button className="btn-ghost ml-auto" disabled={busy} onClick={() => void run(() => disablePush(user.uid), 'Notifications désactivées')}>
              Désactiver
            </button>
          </div>
        ) : (
          (state === 'off' || state === 'denied') && (
            <button className="btn-primary py-3" disabled={busy} onClick={() => void run(() => enablePush(user.uid, family.id), 'Notifications activées')}>
              <Icon name="sparkle" className="size-4" /> Activer les notifications sur cet appareil
            </button>
          )
        )}
      </div>
    </Modal>
  );
}

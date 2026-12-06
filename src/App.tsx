import { lazy, Suspense, type ComponentType } from 'react';
import { Route, Routes } from 'react-router';
import { SessionGate } from './components/SessionGate';
import { GamesProvider } from './components/GamesProvider';
import { firebaseConfigured } from './lib/firebase';
import ListPage from './pages/ListPage';
import Spinner from './components/Spinner';
import Toaster from './components/Toaster';
import ScrollManager from './components/ScrollManager';

/** Page chargée à la demande. Fichier introuvable (nouvelle version déployée entre-temps) → un seul rechargement. */
function page(load: () => Promise<{ default: ComponentType }>) {
  return lazy(() =>
    load().then(
      (m) => {
        sessionStorage.removeItem('ludo.chunkReload');
        return m;
      },
      (e: unknown) => {
        if (!sessionStorage.getItem('ludo.chunkReload')) {
          sessionStorage.setItem('ludo.chunkReload', '1');
          location.reload();
          return new Promise<never>(() => {});
        }
        throw e;
      },
    ),
  );
}
// la liste (page d'accueil) reste dans le paquet principal ; le reste arrive à l'ouverture
const DetailPage = page(() => import('./pages/DetailPage'));
const FamilyPage = page(() => import('./pages/FamilyPage'));
const AlreadyInFamily = page(() => import('./pages/AlreadyInFamily'));
const PickPage = page(() => import('./pages/PickPage'));
const StatsPage = page(() => import('./pages/StatsPage'));
const CrowdfundingPage = page(() => import('./pages/CrowdfundingPage'));

export default function App() {
  if (!firebaseConfigured) {
    return (
      <div className="mx-auto max-w-md p-6">
        <h1 className="mb-2 text-xl font-semibold">Configuration Firebase manquante</h1>
        <p className="text-sm text-slate-500">
          Copie <code>.env.example</code> en <code>.env</code>, remplis la config web Firebase puis relance le build.
        </p>
      </div>
    );
  }
  return (
    <SessionGate>
      <GamesProvider>
        <Suspense fallback={<Spinner full />}>
          <ScrollManager />
          <Routes>
            <Route path="/" element={<ListPage />} />
            <Route path="/jeu/:id" element={<DetailPage />} />
            <Route path="/famille" element={<FamilyPage />} />
            <Route path="/que-jouer" element={<PickPage />} />
            <Route path="/stats" element={<StatsPage />} />
            <Route path="/crowdfunding" element={<CrowdfundingPage />} />
            <Route path="/rejoindre/:code" element={<AlreadyInFamily />} />
            <Route path="*" element={<ListPage />} />
          </Routes>
        </Suspense>
        <Toaster />
      </GamesProvider>
    </SessionGate>
  );
}

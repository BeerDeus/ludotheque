import { useEffect, useLayoutEffect } from 'react';
import { useLocation, useNavigationType } from 'react-router';

const saved = new Map<string, number>();
let current = '';

/**
 * Défilement entre les pages : nouvelle page (fiche d'un jeu, onglet…) → toujours en haut ;
 * retour arrière → position d'origine (ex. revenir dans la liste là où on était).
 */
export default function ScrollManager() {
  const { key } = useLocation();
  const nav = useNavigationType();

  useEffect(() => {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    // les évènements de défilement arrivent après coup : ils sont comptés pour la page affichée (`current`)
    const onScroll = () => current && saved.set(current, window.scrollY);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useLayoutEffect(() => {
    current = key;
    const y = nav === 'POP' ? (saved.get(key) ?? 0) : 0;
    window.scrollTo(0, y);
    if (!y) return;
    // liste pas encore affichée en entier : réessayer quelques images
    let tries = 0;
    let raf = 0;
    const again = () => {
      if (Math.abs(window.scrollY - y) < 2 || ++tries > 30) return;
      window.scrollTo(0, y);
      raf = requestAnimationFrame(again);
    };
    raf = requestAnimationFrame(again);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seulement au changement de page
  }, [key]);

  return null;
}

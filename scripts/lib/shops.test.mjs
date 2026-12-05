import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SHOPS, bestOffer, matchScore, promoOf } from './shops.mjs';

test('Philibert : prix barré, occasion', () => {
  const html = `<div class="product-card shadow-light product-card--full" data-pid="1"><div class="badge bg-badge-secondhand"><span class="badge-label">Occasion</span></div>
  <a class="h6 mb-0 product-card__title stretched-link d-block" href="/fr/x/1-frosthaven.html">Frosthaven - Occasion</a>
  <p class="product-card__price text-large color-status-error">183,96€</p><p class="product-card__price--old text-line-through">229,95€</p></div>
  <div class="product-card shadow-light product-card--full" data-pid="2"><a class="h6 mb-0 product-card__title stretched-link d-block" href="/fr/matagot/62922-aeon-s-end.html">Aeon&#039;s End</a>
  <p class="product-card__price text-large color-text">48,50€</p><button class="product-card__button product-card__button--oos"></button></div>`;
  const [used, ok] = SHOPS.philibert.parse(html);
  assert.deepEqual([used.used, used.price, used.regular], [true, 183.96, 229.95]);
  assert.deepEqual(ok, { title: "Aeon's End", url: 'https://www.philibertnet.com/fr/matagot/62922-aeon-s-end.html', price: 48.5, regular: undefined, inStock: false, used: false });
});

test('BCD : HTML minifié avec promo', () => {
  const html = `<article class="col-12 js-product-miniature product-miniature style-1"><h2 class="h3 product-title"><a href=https://www.bcd-jeux.fr/x/1-dnup.html>Dnup</a></h2>
  <div class=product-price-and-shipping><span class=regular-price>10,90 €</span> <span class="current-price-discount price">9,81 €</span></div></article>`;
  assert.deepEqual(SHOPS.bcd.parse(html)[0], { title: 'Dnup', url: 'https://www.bcd-jeux.fr/x/1-dnup.html', price: 9.81, regular: 10.9, inStock: true });
});

test('Ludum : remise fidélité ignorée, promo lue', () => {
  const html = `<article class="product-miniature"><div class="product-title text-left"> <a href="https://www.ludum.fr/a/gloomhaven-458" >Gloomhaven</a></div>
  <div class="price " content="63.9"> 63,90 € <div class="miniludoreduc"> 57,51 € </div></div></article>
  <article class="product-miniature"><div class="product-title text-left"> <a href="https://www.ludum.fr/a/5-royaumes" >5 Royaumes</a></div>
  <div class="price ludo" content="6.75"> 6,75 € </div><div class="miniludoreduc"> <span class="regular-price">13,50 €</span></div></article>`;
  const [a, b] = SHOPS.ludum.parse(html);
  assert.deepEqual([a.price, a.regular], [63.9, undefined]);
  assert.deepEqual([b.price, b.regular], [6.75, 13.5]);
});

test('Espritjeu : prix barré, rupture', () => {
  const html = `<div class="product_box column"><h3 class="bp_designation"> <a href="https://www.espritjeu.com/pack.html"> Pack Claustrophobia 1692 </a></h3>
  <div class="bp_prix"> <!-- PRICE --> <div> 128,40 &euro; </div> <div><span class="barrer_prix"> 148,40 &euro; </span></div> <!-- END PRICE --></div>
  <span class="articleRupture">Indisponible</span></div>`;
  assert.deepEqual(SHOPS.espritjeu.parse(html)[0], { title: 'Pack Claustrophobia 1692', url: 'https://www.espritjeu.com/pack.html', price: 128.4, regular: 148.4, inStock: false });
});

test('correspondance du nom', () => {
  assert.ok(matchScore("Aeon's End", "Aeon's End") > 0);
  assert.equal(matchScore("Aeon's End", "Aeon's End - Les Parias"), 0);
  assert.equal(matchScore('Gloomhaven', 'Gloomhaven : Boutons & Bestioles'), 0);
  assert.equal(matchScore('Gloomhaven', 'Set de Vignettes Amovibles - Gloomhaven'), 0);
  assert.ok(matchScore('Gloomhaven : Aventures à Havrenuit', 'Gloomhaven VF - Aventures à Havrenuit') > 0);
  assert.ok(matchScore('Gloomhaven : Les Mâchoires du Lion', 'Gloomhaven Les Mâchoires du Lion') > 0);
  assert.ok(matchScore('Spirit Island', 'Spirit Island - Édition Deluxe') > 0);
  assert.equal(matchScore('Spirit Island', 'Spirit Island - Extension Branches et Griffes'), 0);
  const items = [
    { title: 'Destinies', url: 'u1', price: 40, used: true },
    { title: 'Destinies', url: 'u2', price: 45, inStock: false },
    { title: 'Destinies', url: 'u3', price: 46, inStock: true },
  ];
  assert.equal(bestOffer(items, 'Destinies').url, 'u3');
  assert.equal(bestOffer(items, 'Destinies', { ignore: ['u3'] }).url, 'u2');
});

test('promo : prix barré ou baisse', () => {
  assert.deepEqual(promoOf({ price: 40, regular: 50 }), { from: 50, pct: 20, kind: 'shop' });
  assert.deepEqual(promoOf({ price: 45 }, { price: 50 }), { from: 50, pct: 10, kind: 'drop' });
  assert.equal(promoOf({ price: 49 }, { price: 50 }), null);
  assert.equal(promoOf({ price: 49.5, regular: 50 }), null);
});

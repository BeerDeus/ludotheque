import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateCampaign } from './crowdfunding.mjs';

const ok = {
  id: 'mon-jeu',
  name: 'Mon jeu',
  platform: 'kickstarter',
  url: 'https://www.kickstarter.com/projects/x/mon-jeu',
  status: 'live',
  endsAt: '2026-12-22',
  summary: 'Résumé',
  french: 'yes',
};

test('campagne valide', () => assert.deepEqual(validateCampaign(ok), []));

test('erreurs détectées', () => {
  assert.match(validateCampaign({ ...ok, status: 'open' }).join(), /status/);
  assert.match(validateCampaign({ ...ok, endsAt: undefined }).join(), /endsAt requis/);
  assert.match(validateCampaign({ ...ok, id: '_scan' }).join(), /id/);
  assert.match(validateCampaign({ ...ok, foo: 1 }).join(), /inconnu/);
  assert.match(validateCampaign({ ...ok, pledges: [{ name: 'Core', price: '85' }] }).join(), /pledges\[0\]/);
  assert.match(validateCampaign({ ...ok, url: 'http://x' }).join(), /https/);
});

test('crowdfunding/campaigns.json est valide', () => {
  const feed = JSON.parse(readFileSync(new URL('../../crowdfunding/campaigns.json', import.meta.url), 'utf8'));
  for (const c of feed.campaigns) assert.deepEqual(validateCampaign(c), [], c.id);
  const ids = feed.campaigns.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length, 'ids uniques');
});

// ---------- données vérifiées ----------
import { liveFromGamefound, parseCampaignUrl, parseKickstarterWidget, parseVersions, radarMatch } from './crowdfunding-live.mjs';
import { deriveStatus, mergeVerified } from './crowdfunding.mjs';

test('parseCampaignUrl', () => {
  assert.deepEqual(parseCampaignUrl('https://gamefound.com/en/projects/awaken-realms/scoundrels'), { platform: 'gamefound', creator: 'awaken-realms', slug: 'scoundrels' });
  assert.deepEqual(parseCampaignUrl('https://www.kickstarter.com/projects/lucky-duck-games/accidental-heroes-0?ref=x'), {
    platform: 'kickstarter',
    creator: 'lucky-duck-games',
    slug: 'accidental-heroes-0',
  });
  assert.equal(parseCampaignUrl('https://ulule.com/foo'), null);
});

test('liveFromGamefound', () => {
  const p = { backerCount: 10, campaignStartDate: '2026-12-01T17:00:00Z', campaignEndDate: '2026-12-22T19:00:00Z', campaignGoal: 1000, fundsGathered: 2500.4, currencyShortName: 'EUR', followerCount: 5, projectImageUrl: 'https://imgcdn.gamefound.com/x.jpg' };
  const l = liveFromGamefound(p, Date.parse('2026-12-04'));
  assert.equal(l.state, 'live');
  assert.equal(l.percent, 250);
  assert.equal(l.raised, 2500);
  assert.equal(liveFromGamefound(p, Date.parse('2026-12-23')).state, 'ended');
  assert.equal(liveFromGamefound(p, Date.parse('2026-11-01')).state, 'upcoming');
});

test('parseKickstarterWidget', () => {
  const html = `<html><head><title>Storyfold: Buried Truths</title></head><body><div data-end-time="2026-12-18T18:00:00-05:00"></div>
    <img src="https://i.kickstarter.com/assets/1.png?a=1&amp;b=2"><span>1046%</span><span>funded</span><span>CA$ 261,591</span><span>pledged</span></body></html>`;
  const w = parseKickstarterWidget(html);
  assert.equal(w.endsAt, '2026-12-18T18:00:00-05:00');
  assert.equal(w.percent, 1046);
  assert.equal(w.currency, 'CAD');
  assert.equal(w.raised, 261591);
  assert.equal(w.imageUrl, 'https://i.kickstarter.com/assets/1.png?a=1&b=2');
});

test('parseVersions (BGG)', () => {
  const xml = `<items><item type="boardgame" id="1"><versions>
    <item type="boardgameversion" id="10"><name type="primary" value="French edition"/><link type="language" id="2187" value="French"/><link type="boardgamepublisher" id="3" value="Matagot"/><yearpublished value="2027"/></item>
    <item type="boardgameversion" id="11"><name type="primary" value="English edition"/><link type="language" id="2184" value="English"/></item>
  </versions></item></items>`;
  const v = parseVersions(xml);
  assert.equal(v.length, 2);
  assert.deepEqual(v[0], { name: 'French edition', languages: ['French'], publishers: ['Matagot'], year: 2027 });
});

test('mergeVerified / deriveStatus', () => {
  const ed = { ...ok, status: 'live', french: 'unknown', pledges: [{ name: 'Core', price: 69, currency: 'EUR' }] };
  assert.equal(deriveStatus('live', { state: 'ended' }), 'ended');
  assert.equal(deriveStatus('late', { state: 'ended' }), 'late');
  assert.equal(deriveStatus('upcoming', { state: 'live' }), 'live');
  const m = mergeVerified(ed, { live: { state: 'live', endsAt: '2026-12-22T19:00:00Z', backers: 5, raised: 1000, percent: 120 }, bgg: { frenchVersions: [{ name: 'VF' }], playersMin: 1 } });
  assert.equal(m.endsAt, '2026-12-22T19:00:00Z');
  assert.equal(m.backers, 5);
  assert.equal(m.funded, 120);
  assert.match(m.raised, /1\s?000\s?€/);
  assert.equal(m.french, 'later');
  assert.equal(m.playersMin, 1);
  assert.equal(mergeVerified({ ...ed, french: 'yes' }, { bgg: { frenchVersions: [{ name: 'VF' }] } }).french, 'yes');
});

test('radarMatch', () => {
  assert.deepEqual(radarMatch('Scoundrels', 'a fully cooperative, stealth-driven dungeon crawler'), ['coop', 'dungeon crawler']);
  assert.deepEqual(radarMatch('Dungeon Tiles', 'STL files for 3D printing dungeon crawlers'), []);
});

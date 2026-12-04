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

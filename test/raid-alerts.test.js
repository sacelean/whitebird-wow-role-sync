import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildRaidAlerts, guildDate, sendDailyRaidAlerts } from '../src/raid-alerts.js';

const date = '2026-12-08';
const raid = (changes = {}) => ({ id: 1, date, start_time: '23:30', instance: 'Raid', status: 'Planned', present_size: 19, total_size: 30, ...changes });
test('only today below 20; ignore cancelled, other days and full raids', () => {
  const alerts = buildRaidAlerts({ raids: [raid(), raid({id: 2, present_size: 20}), raid({id: 3, present_size: 21}), raid({id: 4, status: 'Cancelled'}), raid({id: 5, date: '2026-12-09'}), raid({id: 6, status: 'Locked', present_size: 0})] }, date);
  assert.deepEqual(alerts.map(a => a.id), [1, 6]);
  assert.match(alerts[0].content, /19\/20/);
  assert.match(alerts[0].content, /Faltan \*\*1\*\*/);
  assert.deepEqual(buildRaidAlerts({raids: []}, date), []);
});
test('malformed counts never produce false zero alerts; duplicate events are not repeated', () => {
  for (const present_size of [undefined, null, '19', -1, 1.5]) {
    assert.throws(() => buildRaidAlerts({raids: [raid({present_size})]}, date));
  }
  assert.throws(() => buildRaidAlerts({}, date));
  assert.equal(buildRaidAlerts({raids: [raid(), raid()]}, date).length, 1);
});
test('today is Madrid local date across midnight and daylight saving', () => {
  assert.equal(guildDate('Europe/Madrid', Date.parse('2026-12-07T23:30Z')), date);
  assert.equal(guildDate('Europe/Madrid', Date.parse('2026-07-07T22:30Z')), '2026-07-08');
});
test('sends to officers with no mentions; API errors never send a shortage', async () => {
  const sent = [];
  const guild = {channels: {fetch: async id => {assert.equal(id, 'officers'); return {isTextBased: () => true, send: async m => sent.push(m)};}}};
  const config = {apiKey: 'key', channelId: 'officers', timeZone: 'Europe/Madrid', now: Date.parse('2026-12-08T10:00Z'), fetcher: async (url, opts) => {
    assert.equal(url, 'https://wowaudit.com/v1/raids');
    assert.equal(opts.headers.Authorization, 'Bearer key');
    return {ok: true, json: async () => ({raids: [raid()]})};
  }};
  await sendDailyRaidAlerts(guild, config);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].allowedMentions, {parse: []});
  await assert.rejects(sendDailyRaidAlerts(guild, {...config, fetcher: async () => ({ok: false, status: 401})}));
  await sendDailyRaidAlerts(guild, {...config, apiKey: undefined});
  assert.equal(sent.length, 1);
});

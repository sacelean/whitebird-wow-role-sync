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

function dailyCheck(raids, overrides = {}) {
  const calls = [];
  const sent = [];
  const guild = {
    id: 'guild',
    channels: {
      fetch: async id => ({
        isTextBased: () => true,
        send: async message => sent.push({ id, ...message })
      })
    }
  };
  const config = {
    apiKey: 'key', channelId: 'officers', timeZone: 'Europe/Madrid',
    now: Date.parse('2026-12-08T21:00Z'),
    fetcher: async url => {
      calls.push(url);
      return { ok: true, json: async () => ({ raids }) };
    },
    getAssignments: id => {
      assert.equal(id, guild.id);
      return [
        { weekday: 'monday', cauldron_type: 'potis', character_name: 'Luna' },
        { weekday: 'tuesday', cauldron_type: 'potis', character_name: 'Sol' },
        { weekday: 'tuesday', cauldron_type: 'potis2', character_name: 'Sol' },
        { weekday: 'tuesday', cauldron_type: 'frascos', character_name: 'Nube' }
      ];
    },
    getLinks: id => {
      assert.equal(id, guild.id);
      return ['Luna', 'Sol', 'Nube', 'Libre'].map(name => ({
        character_name: name, user_id: name, raider_channel_id: 'raider-' + name
      }));
    },
    ...overrides
  };
  return { calls, sent, guild, run: () => sendDailyRaidAlerts(guild, config) };
}

test('lunes festivo con asignación pero sin raid activa no envía ningún aviso', async () => {
  const monday = '2026-12-07';
  for (const raids of [
    [], [raid()], [raid({ date: monday, status: 'Cancelled' })],
    [raid({ date: monday, status: 'CANCELED' }), raid({ id: 2, date: '2026-12-14' })]
  ]) {
    const check = dailyCheck(raids, {
      now: Date.parse(monday + 'T21:00Z'),
      getLinks: () => assert.fail('Sin evento no se deben buscar destinatarios')
    });
    check.guild.channels.fetch = () => assert.fail('No debe contactar con Discord');
    await check.run();
    assert.equal(check.calls.length, 1);
    assert.deepEqual(check.sent, []);
  }
});

test('una raid completa permite calderos incluso sin canal de oficiales', async () => {
  for (const status of ['Planned', 'LOCKED']) {
    const check = dailyCheck([raid({ status, present_size: 20 })], { channelId: '' });
    await check.run();
    assert.deepEqual(check.calls, ['https://wowaudit.com/v1/raids']);
    assert.deepEqual(check.sent.map(item => item.id), ['raider-Sol', 'raider-Nube']);
    assert.deepEqual(check.sent[0].allowedMentions, { users: ['Sol'] });
    assert.match(check.sent[0].content, /los dos calderos de pociones/);
    assert.match(check.sent[0].content, /mitad del combate/);
    assert.match(check.sent[1].content, /caldero de frascos/);
  }
});

test('una sola consulta para oficiales y calderos, un recordatorio por persona aunque haya varias raids', async () => {
  const check = dailyCheck([raid(), raid(), raid({ id: 2, status: 'Cancelled' }),
    raid({ id: 3, status: 'Locked', present_size: 0 }), raid({ id: 4, present_size: 23 })]);
  await check.run();
  assert.equal(check.calls.length, 1);
  assert.deepEqual(check.sent.map(item => item.id), ['officers', 'officers', 'raider-Sol', 'raider-Nube']);
  assert.match(check.sent[0].content, /19\/20/);
  assert.match(check.sent[1].content, /0\/20/);
});

test('la fecha del evento y el reparto usan el mismo día local aunque UTC sea el día anterior', async () => {
  const check = dailyCheck([raid({ present_size: 24 })], { now: Date.parse('2026-12-07T23:15Z') });
  await check.run();
  assert.deepEqual(check.sent.map(item => item.id), ['raider-Sol', 'raider-Nube']);
});

test('sin clave o sin calendario fiable no usa el reparto como alternativa', async () => {
  const missing = dailyCheck([raid()], { apiKey: '   ' });
  await missing.run();
  assert.deepEqual(missing.calls, []);
  assert.deepEqual(missing.sent, []);
  for (const check of [
    dailyCheck([raid()], { fetcher: async () => ({ ok: false, status: 401 }) }),
    dailyCheck(undefined), dailyCheck([raid({ status: 'Unknown' })]),
    dailyCheck([raid(), raid({ status: 'Cancelled' })])
  ]) {
    await assert.rejects(check.run(), /WoWAudit/);
    assert.deepEqual(check.sent, []);
  }
});

test('una alerta de oficiales fallida no bloquea el reparto de una raid verificada', async () => {
  const inaccessible = dailyCheck([raid()]);
  const fetchChannel = inaccessible.guild.channels.fetch;
  inaccessible.guild.channels.fetch = async id => id === 'officers' ? null : fetchChannel(id);
  for (const check of [inaccessible, dailyCheck([raid({ present_size: null })])]) {
    await check.run();
    assert.deepEqual(check.sent.map(item => item.id), ['raider-Sol', 'raider-Nube']);
  }
});

test('un día sin asignaciones mantiene la alerta de oficiales', async () => {
  const check = dailyCheck([raid()], {
    getAssignments: () => [], getLinks: () => assert.fail('No hay calderos que enviar')
  });
  await check.run();
  assert.deepEqual(check.sent.map(item => item.id), ['officers']);
});

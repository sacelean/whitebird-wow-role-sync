import assert from 'node:assert/strict';
import { after, beforeEach, mock, test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Client, Events, MessageFlags, REST } from 'discord.js';
import { buildDailyCauldronReminders, formatCauldronReminder } from '../src/daily-cauldron.js';

const dir = mkdtempSync(join(tmpdir(), 'whitebird-calderos-'));
const guildId = '100000000000001';
const roster = '100000000000002';
const alchemy = '100000000000003';
const officer = '100000000000004';
Object.assign(process.env, {
  DATABASE_PATH: join(dir, 'test.sqlite'),
  DISCORD_GUILD_ID: guildId, DISCORD_CLIENT_ID: '100000000000005', DISCORD_TOKEN: 'test',
  OFFICER_ROLE_IDS: officer, BLIZZARD_CLIENT_ID: 'test', BLIZZARD_CLIENT_SECRET: 'test',
  WOW_REGION: 'eu', WOW_LOCALE: 'en_US', WOW_GUILD_REALM_SLUG: 'sanguino', WOW_GUILD_SLUG: 'whitebird',
  WOW_RANK_ROLE_IDS: '{}', WOW_ROSTER_ROLE_ID: roster, WOW_PROFESSION_ROLE_IDS: JSON.stringify({ Alchemy: alchemy })
});

const { db, saveWowLink, setCauldronAssignment, getCauldronAssignments, getWowLinks, setCauldronPanel } = await import('../src/database.js');

// Capture the actual command schema and dispatch without registering or connecting to Discord.
let commands, dispatch;
const put = mock.method(REST.prototype, 'put', async (_, { body }) => { commands = body; });
const login = mock.method(Client.prototype, 'login', async function () {
  [dispatch] = this.listeners(Events.InteractionCreate);
});
const registrationLog = mock.method(console, 'log', () => {});
try {
  await import('../src/register-commands.js');
  await import('../src/index.js');
} finally {
  registrationLog.mock.restore();
  put.mock.restore();
  login.mock.restore();
}
after(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const members = new Map();
const edits = [];
const guild = {
  id: guildId,
  roles: { fetch: async () => new Set([roster, alchemy]) },
  members: {
    me: {},
    fetch: async ({ user, force }) => {
      assert.equal(force, true);
      const member = members.get(user);
      if (member instanceof Error) throw member;
      return member;
    }
  },
  channels: {
    fetch: async (id) => ({
      id, isTextBased: () => true, permissionsFor: () => ({ has: () => id !== 'blocked' }),
      messages: { fetch: async () => ({ edit: async (payload) => edits.push(payload) }) }
    })
  }
};

function addMember(name, roles = [roster, alchemy], channel = 'raider', realm = 'sanguino') {
  const id = String(200000000000000 + members.size);
  saveWowLink(guildId, id, name, realm, channel);
  members.set(id, { user: { bot: false }, roles: { cache: new Set(roles) } });
  return id;
}

function request(commandName, options = {}, overrides = {}) {
  const replies = [];
  const record = (value) => replies.push(typeof value === 'string' ? { content: value } : value);
  return {
    commandName, guildId, guild, replies,
    user: { id: 'moderator' }, member: { roles: { cache: new Set([officer]) } },
    options: {
      getString: (name) => options[name] ?? null,
      getUser: () => options.usuario ? { id: options.usuario } : null
    },
    isStringSelectMenu: () => !commandName, isChatInputCommand: () => Boolean(commandName),
    isButton: () => false, isModalSubmit: () => false,
    deferReply: async ({ flags }) => assert.equal(flags, MessageFlags.Ephemeral),
    deferUpdate: async () => {}, editReply: record, reply: record, followUp: record,
    ...overrides
  };
}

async function run(command, options, overrides) {
  const interaction = request(command, options, overrides);
  await dispatch(interaction);
  return interaction.replies[0];
}

function pick(page, label) {
  const menu = page.components[0].toJSON().components[0];
  return { customId: menu.custom_id, values: [menu.options.find((item) => item.label === label).value] };
}

const monday = (tipo, usuario) => ({ dia: 'monday', tipo, usuario });
const owner = (slot) => getCauldronAssignments(guildId).find((row) => row.weekday === 'monday' && row.cauldron_type === slot)?.character_name;

beforeEach(() => {
  db.exec('DELETE FROM wow_links; DELETE FROM wow_cauldron_assignments; DELETE FROM wow_cauldron_panels');
  members.clear();
  edits.length = 0;
  setCauldronPanel(guildId, 'public', 'panel');
  setCauldronAssignment(guildId, 'monday', 'potis', 'Uno');
  setCauldronAssignment(guildId, 'monday', 'frascos', 'Titular');
  addMember('Uno');
  addMember('Titular');
});

test('registra los tres turnos y permite elegir un relevo sin indicar usuario', () => {
  const byName = (name) => commands.find((command) => command.name === name).options;
  const assign = byName('calderos-asignar');
  assert.deepEqual(assign[1].choices.map((item) => item.value), ['potis', 'potis2', 'frascos']);
  assert.deepEqual(byName('calderos-quitar')[1].choices, assign[1].choices);
  assert.deepEqual(assign.map((option) => option.required), [true, true, false]);
  assert.equal(byName('calderos-disponibles')[0].required, false);
});

test('mantiene el reparto previo, avisa a tres personas y quita solo Potis 2 del lunes', async () => {
  const id = addMember('Dos');
  setCauldronAssignment(guildId, 'tuesday', 'potis2', 'Dos');
  setCauldronAssignment('other', 'monday', 'potis2', 'Otro');
  await run('calderos-asignar', monday('potis2', id));
  assert.match(edits[0].content, /Potis 1: Uno\n🧪 Potis 2: Dos\n🧴 Frascos: Titular/);
  assert.deepEqual(edits[0].allowedMentions, { parse: [] });
  assert.equal((await run('calderos-ver')).content, edits[0].content);
  const daily = () => buildDailyCauldronReminders(getCauldronAssignments(guildId), getWowLinks(guildId), 'monday');
  assert.equal(daily().reminders.length, 3);
  assert.deepEqual(daily().reminders.find(({ link }) => link.user_id === id).types, ['segundo caldero de pociones']);
  await run('calderos-quitar', monday('potis2'));
  assert.equal(daily().reminders.length, 2);
  assert.match(edits[1].content, /Potis: Uno\n🧴 Frascos: Titular/);
  assert.equal(owner('potis2'), undefined);
  assert.equal(getCauldronAssignments(guildId).find((item) => item.weekday === 'tuesday').character_name, 'Dos');
  assert.equal(getCauldronAssignments('other')[0].character_name, 'Otro');
});

test('el reparto explica cuándo poner Potis 2 una sola vez mientras haya algún turno', async () => {
  const id = addMember('Dos');
  const tuesday = { dia: 'tuesday', tipo: 'potis2', usuario: id };
  await run('calderos-asignar', monday('potis2', id));
  await run('calderos-asignar', tuesday);
  const timing = /a mitad del combate, cuando se agoten las pociones del caldero principal/g;
  assert.equal(edits[1].content.match(timing).length, 1);
  assert.equal((await run('calderos-ver')).content, edits[1].content);
  await run('calderos-quitar', monday('potis2'));
  assert.match(edits[2].content, timing);
  await run('calderos-quitar', tuesday);
  assert.doesNotMatch(edits[3].content, /Potis 2|mitad del combate/);
});

test('solo quien lleva Potis 2 recibe la indicación en su aviso del día', async () => {
  const id = addMember('Dos');
  await run('calderos-asignar', monday('potis2', id));
  setCauldronAssignment(guildId, 'tuesday', 'potis', 'Dos');
  const daily = (day) => buildDailyCauldronReminders(getCauldronAssignments(guildId), getWowLinks(guildId), day).reminders;
  const messages = daily('monday').filter(({ types }) => formatCauldronReminder(types).includes('mitad del combate'));
  assert.deepEqual(messages.map(({ link }) => link.user_id), [id]);
  assert.match(formatCauldronReminder(messages[0].types), /antes de la raid\.[\s\S]*cuando se agoten las pociones del caldero principal/);
  assert.doesNotMatch(formatCauldronReminder(daily('tuesday')[0].types), /mitad del combate/);
});

test('el mensaje público y la vista privada solo muestran los puestos y días con responsable', async () => {
  const checkPanel = async (rows) => {
    const content = edits.at(-1).content;
    assert.equal((await run('calderos-ver')).content, content);
    assert.deepEqual(content.split('\n').filter((line) => /^[🧪🧴]/u.test(line)), rows);
    assert.doesNotMatch(content, /Sin asignar|Martes|Miércoles|Jueves/);
    assert.equal(content.includes('Lunes'), rows.length > 0);
    assert.equal(content.includes('Todavía no hay calderos asignados.'), rows.length === 0);
  };
  await run('calderos-asignar', monday('potis2', addMember('Dos')));
  await checkPanel(['🧪 Potis 1: Uno', '🧪 Potis 2: Dos', '🧴 Frascos: Titular']);
  await run('calderos-quitar', monday('potis2'));
  await checkPanel(['🧪 Potis: Uno', '🧴 Frascos: Titular']);
  await run('calderos-quitar', monday('potis'));
  await checkPanel(['🧴 Frascos: Titular']);
  await run('calderos-asignar', monday('potis2', addMember('Suplente')));
  await checkPanel(['🧪 Potis 2: Suplente', '🧴 Frascos: Titular']);
  await run('calderos-quitar', monday('frascos'));
  await checkPanel(['🧪 Potis 2: Suplente']);
  await run('calderos-quitar', monday('potis2'));
  await checkPanel([]);
});

test('filtra por ambos roles, main único y canal accesible, y separa libres de suplentes', async () => {
  addMember('Zeta');
  addMember('Ámbar');
  setCauldronAssignment(guildId, 'tuesday', 'potis2', 'A\u0301MBAR');
  addMember('Sinprof', [roster]);
  addMember('Sinrol', [alchemy]);
  addMember('Sincanal', undefined, null);
  addMember('Sinpermiso', undefined, 'blocked');
  addMember('Igual');
  addMember('Igual', undefined, 'raider', 'zuljin');
  members.get(addMember('Robot')).user.bot = true;
  members.set(addMember('Ausente'), Object.assign(new Error('gone'), { code: 10007 }));
  const free = await run('calderos-disponibles');
  assert.match(free.content, /0\/2[\s\S]*Zeta[\s\S]*1\/2[\s\S]*Ámbar.*martes.*Potis 2/);
  assert.match(free.content, /Titular.*lunes.*Frascos/);
  assert.match(free.content, /Uno.*lunes.*Potis 1/);
  assert.doesNotMatch(free.content, /Sinprof|Sinrol|Sincanal|Sinpermiso|Igual|Robot|Ausente|parcial/);
  assert.deepEqual(free.allowedMentions, { parse: [] });
  const day = await run('calderos-disponibles', { dia: 'monday' });
  assert.match(day.content, /Zeta[\s\S]*Ámbar.*martes/);
  assert.match(day.content, /Ámbar[\s\S]*Ya cubren un caldero ese día[\s\S]*Titular.*lunes[\s\S]*Uno.*lunes/);
  assert.deepEqual(day.components, []);
  assert.equal(edits.length, 0);
});

test('el selector sustituye solo al responsable de frascos y retira el menú tras guardar', async () => {
  addMember('Relevo');
  setCauldronAssignment(guildId, 'monday', 'potis2', 'Dos');
  const page = await run('calderos-asignar', monday('frascos'));
  assert.match(page.content, /Responsable actual · Titular/);
  assert.equal(edits.length, 0);
  const done = await run(null, {}, pick(page, 'Relevo'));
  assert.deepEqual(done.components, []);
  assert.match(done.content, /Titular → \*\*Relevo/);
  assert.equal(owner('frascos'), 'Relevo');
  assert.equal(owner('potis'), 'Uno');
  assert.equal(owner('potis2'), 'Dos');
  assert.equal(edits.length, 1);
  assert.doesNotMatch(edits[0].content, /Titular/);
});

test('añade Potis 2 desde el menú y conserva la asignación aunque falte el panel', async () => {
  addMember('Suplente');
  db.exec('DELETE FROM wow_cauldron_panels');
  const page = await run('calderos-asignar', monday('potis2'));
  const selected = pick(page, 'Suplente');
  const result = await run(null, {}, selected);
  assert.match(result.content, /Cambio guardado.*calderos-publicar/);
  assert.equal(owner('potis2'), 'Suplente');
  assert.match((await run('calderos-disponibles')).content, /Suplente.*lunes.*Potis 2/);
  assert.match((await run('calderos-disponibles', { dia: 'monday' })).content, /Suplente.*lunes.*Potis 2/);
  assert.equal(edits.length, 0);
});

test('admite dos turnos en días distintos, bloquea el tercero y libera al sustituir', async () => {
  const id = addMember('Ámbar');
  setCauldronAssignment(guildId, 'tuesday', 'frascos', 'A\u0301MBAR');
  const menu = await run('calderos-asignar', monday('potis2'));
  const option = menu.components[0].toJSON().components[0].options.find((item) => item.label === 'Ámbar');
  assert.match(option.description, /1\/2.*martes.*Frascos/);
  const second = await run(null, {}, pick(menu, 'Ámbar'));
  assert.match(second.content, /2\/2/);
  assert.equal(owner('potis2'), 'Ámbar');
  const repeated = await run('calderos-asignar', monday('potis2', id));
  assert.match(repeated.content, /ya está asignado/);
  assert.doesNotMatch((await run('calderos-disponibles')).content, /Ámbar/);
  assert.doesNotMatch((await run('calderos-disponibles', { dia: 'wednesday' })).content, /Ámbar/);
  const third = { dia: 'wednesday', tipo: 'potis' };
  setCauldronAssignment(guildId, 'wednesday', 'potis', 'Actual');
  const full = await run('calderos-asignar', third);
  assert.ok(!full.components[0].toJSON().components[0].options.some((item) => item.label === 'Ámbar'));
  const denied = await run('calderos-asignar', { ...third, usuario: id });
  assert.match(denied.content, /máximo de 2 calderos semanales/);
  assert.equal(getCauldronAssignments(guildId).find((row) => row.weekday === 'wednesday').character_name, 'Actual');
  assert.equal(edits.length, 1);
  await run('calderos-asignar', monday('potis2', addMember('Relevo')));
  assert.match((await run('calderos-disponibles')).content, /Ámbar.*martes/);
  assert.match((await run('calderos-asignar', { ...third, usuario: id })).content, /2\/2/);
  await run('calderos-quitar', third);
  assert.match((await run('calderos-disponibles')).content, /Ámbar.*martes/);
});

test('dos selectores abiertos a la vez no permiten pasar de dos turnos', async () => {
  addMember('Suplente');
  setCauldronAssignment(guildId, 'thursday', 'frascos', 'Suplente');
  const first = pick(await run('calderos-asignar', monday('potis2')), 'Suplente');
  const second = pick(await run('calderos-asignar', { dia: 'tuesday', tipo: 'potis' }), 'Suplente');
  const results = await Promise.all([run(null, {}, first), run(null, {}, second)]);
  assert.equal(results.filter((reply) => reply.content.includes('ha cambiado')).length, 1);
  assert.equal(edits.length, 1);
  assert.equal(getCauldronAssignments(guildId).filter((row) => row.character_name === 'Suplente').length, 2);
});

test('respeta turnos anteriores y cuenta cada caldero incluso si coinciden en un día', async () => {
  const id = addMember('Anterior');
  setCauldronAssignment(guildId, 'thursday', 'frascos', 'Anterior');
  setCauldronAssignment(guildId, 'thursday', 'potis', 'Anterior');
  assert.doesNotMatch((await run('calderos-disponibles')).content, /Anterior/);
  assert.match((await run('calderos-asignar', monday('potis2', id))).content, /máximo de 2/);
  assert.equal(getCauldronAssignments(guildId).filter((row) => row.character_name === 'Anterior').length, 2);
  assert.equal(edits.length, 0);
});

test('un selector antiguo no pisa otro cambio ni permite usar un rol retirado', async () => {
  const id = addMember('Relevo');
  const select = pick(await run('calderos-asignar', monday('frascos')), 'Relevo');
  setCauldronAssignment(guildId, 'monday', 'frascos', 'Cambio');
  assert.match((await run(null, {}, select)).content, /ha cambiado/);
  const other = pick(await run('calderos-asignar', monday('potis2')), 'Relevo');
  members.get(id).roles.cache.delete(roster);
  assert.match((await run(null, {}, other)).content, /requisitos/);
  members.get(id).roles.cache.add(roster);
  setCauldronAssignment(guildId, 'wednesday', 'potis', 'Relevo');
  assert.match((await run(null, {}, other)).content, /ha cambiado/);
  assert.equal(owner('frascos'), 'Cambio');
  assert.equal(owner('potis2'), undefined);
  assert.equal(edits.length, 0);
});

test('detecta el cambio de día de un suplente con el mismo número de turnos', async () => {
  addMember('Suplente');
  setCauldronAssignment(guildId, 'tuesday', 'potis', 'Suplente');
  const page = await run('calderos-asignar', monday('frascos'));
  setCauldronAssignment(guildId, 'tuesday', 'potis', 'Otro');
  setCauldronAssignment(guildId, 'thursday', 'frascos', 'Suplente');
  assert.match((await run(null, {}, pick(page, 'Suplente'))).content, /ha cambiado/);
  assert.equal(owner('frascos'), 'Titular');
  assert.equal(edits.length, 0);
});

test('permite las dos potis el mismo día, agrupa el aviso y rechaza el tercero', async () => {
  const id = addMember('Otro');
  await run('calderos-asignar', monday('potis2', id));
  assert.match((await run('calderos-asignar', monday('potis', id))).content, /2\/2/);
  assert.match(edits[1].content, /Potis 1: Otro\n🧪 Potis 2: Otro/);
  assert.match((await run('calderos-asignar', monday('potis2', id))).content, /ya está asignado/);
  assert.match((await run('calderos-asignar', monday('frascos', id))).content, /máximo de 2/);
  assert.equal(owner('frascos'), 'Titular');
  const { reminders } = buildDailyCauldronReminders(getCauldronAssignments(guildId), getWowLinks(guildId), 'monday');
  const mine = reminders.filter(({ link }) => link.user_id === id);
  assert.equal(mine.length, 1);
  assert.match(formatCauldronReminder(mine[0].types), /los dos calderos de pociones.*tenerlos preparados/);
  assert.equal(formatCauldronReminder(mine[0].types).match(/mitad del combate/g).length, 1);
  assert.doesNotMatch((await run('calderos-disponibles')).content, /Otro/);
  assert.equal(edits.length, 2);
});

test('ofrece a quien ya lleva frascos para Potis 2 y no lo ofrece para su propio puesto', async () => {
  const existing = await run('calderos-asignar', monday('frascos'));
  assert.ok(!existing.components[0].toJSON().components[0].options.some((item) => item.label === 'Titular'));
  const page = await run('calderos-asignar', monday('potis2'));
  assert.match(page.content, /Ya cubren un caldero ese día[\s\S]*Titular.*lunes.*Frascos/);
  const result = await run(null, {}, pick(page, 'Titular'));
  assert.match(result.content, /2\/2/);
  const { reminders } = buildDailyCauldronReminders(getCauldronAssignments(guildId), getWowLinks(guildId), 'monday');
  assert.equal(reminders.length, 2);
  const combined = reminders.find(({ link }) => link.character_name === 'Titular');
  assert.match(formatCauldronReminder(combined.types), /el caldero de frascos y el segundo caldero de pociones.*tenerlos preparados/);
  assert.match(formatCauldronReminder(combined.types), /Potis 2.*mitad del combate/);
  const single = reminders.find(({ link }) => link.character_name === 'Uno');
  assert.match(formatCauldronReminder(single.types), /el caldero de pociones.*tenerlo preparado/);
  assert.doesNotMatch((await run('calderos-disponibles', { dia: 'monday' })).content, /Titular/);
  await run('calderos-quitar', monday('frascos'));
  assert.match((await run('calderos-disponibles')).content, /Titular.*lunes.*Potis 2/);
});

test('bloquea vínculos ambiguos y turnos desconocidos', async () => {
  const id = addMember('Otro');
  addMember('Otro', undefined, 'canal', 'zuljin');
  assert.match((await run('calderos-asignar', { dia: 'tuesday', tipo: 'potis', usuario: id })).content, /único/);
  assert.match((await run('calderos-quitar', monday('otro'))).content, /Elige/);
  assert.equal(edits.length, 0);
});

test('protege consultas, escrituras y selector por servidor, oficial y autor', async () => {
  addMember('Relevo');
  const pickData = pick(await run('calderos-asignar', monday('frascos')), 'Relevo');
  for (const command of ['calderos-disponibles', 'calderos-asignar', 'calderos-quitar', null]) {
    const overrides = command ? {} : pickData;
    const rejected = await run(command, monday('frascos'), { ...overrides, member: {} });
    assert.equal(rejected.flags, MessageFlags.Ephemeral);
    assert.match(rejected.content, /oficiales/);
    assert.equal(await run(command, monday('frascos'), { ...overrides, guildId: 'other' }), undefined);
  }
  assert.match((await run(null, {}, { ...pickData, user: { id: 'other' } })).content, /propio/);
  assert.equal(owner('frascos'), 'Titular');
  assert.equal(edits.length, 0);
});

test('sin candidatos o con errores de Discord no ofrece opciones falsas', async () => {
  setCauldronAssignment(guildId, 'tuesday', 'potis', 'Uno');
  setCauldronAssignment(guildId, 'tuesday', 'frascos', 'Titular');
  const empty = await run('calderos-asignar', monday('potis2'));
  assert.deepEqual(empty.components, []);
  assert.match(empty.content, /No he encontrado/);
  members.set(addMember('Fallo'), new Error('red'));
  assert.match((await run('calderos-disponibles')).content, /Lista parcial/);
  process.env.WOW_ROSTER_ROLE_ID = '';
  try {
    assert.match((await run('calderos-disponibles')).content, /WOW_ROSTER_ROLE_ID/);
  } finally {
    process.env.WOW_ROSTER_ROLE_ID = roster;
  }
});

test('divide listas largas en menús privados sin perder candidatos', async () => {
  for (let i = 0; i < 32; i++) addMember(`Main${i}`);
  const interaction = request('calderos-asignar', monday('potis2'));
  await dispatch(interaction);
  assert.equal(interaction.replies[1].flags, MessageFlags.Ephemeral);
  const values = interaction.replies.flatMap(({ content, components }) => {
    assert.ok(content.length <= 2000);
    const menu = components[0].toJSON().components[0];
    assert.ok(menu.options.length <= 25);
    return menu.options.map((option) => option.value);
  });
  assert.equal(new Set(values).size, 34);
});

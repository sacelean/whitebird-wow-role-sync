import { cauldronSlots, findCauldronAssignee } from './cauldrons.js';

export function getGuildWeekday(timeZone, now = Date.now()) {
  return new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long' }).format(new Date(now)).toLowerCase();
}

export function buildDailyCauldronReminders(assignments, links, weekday) {
  const byUser = new Map();
  const unmatched = [];
  for (const assignment of assignments.filter((item) => item.weekday === weekday)) {
    const link = findCauldronAssignee(links, assignment.character_name);
    if (!link) {
      unmatched.push(assignment.character_name);
      continue;
    }
    const current = byUser.get(link.user_id) || { link, types: [] };
    current.types.push(cauldronSlots[assignment.cauldron_type]?.reminder || `caldero de ${assignment.cauldron_type}`);
    byUser.set(link.user_id, current);
  }
  return { reminders: [...byUser.values()], unmatched };
}

export function formatCauldronReminder(types) {
  const potions = [cauldronSlots.potis.reminder, cauldronSlots.potis2.reminder];
  const bothPotions = potions.every((type) => types.includes(type));
  const other = bothPotions ? types.filter((type) => !potions.includes(type)) : types;
  const duties = other.map((type) => `el ${type}`);
  if (bothPotions) duties.unshift('los dos calderos de pociones');
  const reminder = types.length > 1 ? 'tenerlos preparados' : 'tenerlo preparado';
  const message = `Hoy te toca llevar ${duties.join(' y ')}. Recuerda ${reminder} antes de la raid.`;
  return types.includes(cauldronSlots.potis2.reminder) ? `${message}\n${cauldronSlots.potis2.timing}` : message;
}

export async function sendDailyCauldronReminders(guild, assignments, links, weekday) {
  const { reminders, unmatched } = buildDailyCauldronReminders(assignments, links, weekday);
  let sent = 0;
  let skipped = unmatched.length;
  for (const characterName of unmatched) {
    console.warn(`Aviso de caldero omitido: ${characterName} no tiene un vínculo único con canal Raider.`);
  }
  for (const { link, types } of reminders) {
    const channel = await guild.channels.fetch(link.raider_channel_id).catch(() => null);
    if (!channel?.isTextBased()) {
      console.warn(`Aviso de caldero omitido para ${link.character_name}: no se encontró su canal Raider.`);
      skipped += 1;
      continue;
    }
    try {
      await channel.send({
        content: `<@${link.user_id}> ${formatCauldronReminder(types)}`,
        allowedMentions: { users: [link.user_id] }
      });
      sent += 1;
    } catch (error) {
      console.warn(`Aviso de caldero no enviado a ${link.character_name}: ${error.message}`);
      skipped += 1;
    }
  }
  return { sent, skipped };
}

export function nextDailyRun(hour, timeZone, now = Date.now()) {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  });
  const candidate = Math.floor(now / 60_000) * 60_000 + 60_000;
  for (let minute = 0; minute < 48 * 60; minute += 1) {
    const timestamp = candidate + minute * 60_000;
    const parts = Object.fromEntries(formatter.formatToParts(timestamp).map(({ type, value }) => [type, value]));
    if (Number(parts.hour) === hour && Number(parts.minute) === 0) return timestamp;
  }
  throw new Error(`No se encontró la próxima ejecución para la zona horaria ${timeZone}.`);
}

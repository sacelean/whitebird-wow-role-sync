import { getGuildWeekday, sendDailyCauldronReminders } from './daily-cauldron.js';
import { auditGet } from './wowaudit.js';

export function guildDate(timeZone, now = Date.now()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(now).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

// Official GET /v1/raids contract, checked 2026-12-08 at wowaudit.com/api.
function activeRaidsForDate(payload, date) {
  const invalid = () => { throw new Error('WoWAudit: no se pudo verificar el calendario de raids.'); };
  if (!Array.isArray(payload?.raids)) invalid();
  const events = new Map();
  for (const raid of payload.raids) {
    if (!raid || !Number.isSafeInteger(raid.id) || raid.id <= 0 ||
        typeof raid.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raid.date)) invalid();
    if (raid.date !== date) continue;
    if (typeof raid.status !== 'string') invalid();
    const status = raid.status.toLowerCase();
    if (!['planned', 'locked', 'cancelled', 'canceled'].includes(status)) invalid();
    if (events.has(raid.id) && JSON.stringify(events.get(raid.id)) !== JSON.stringify(raid)) invalid();
    events.set(raid.id, raid);
  }
  return [...events.values()].filter(raid => ['planned', 'locked'].includes(raid.status.toLowerCase()));
}

export function buildRaidAlerts(payload, date) {
  return officerAlertsFor(activeRaidsForDate(payload, date), date);
}

// Attendance metadata only affects officer alerts, never the existence of the raid.
function officerAlertsFor(raids, date) {
  for (const raid of raids) {
    if (!Number.isSafeInteger(raid.present_size) || raid.present_size < 0 ||
        typeof raid.start_time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(raid.start_time) ||
        typeof raid.instance !== 'string') {
      throw new Error('WoWAudit: datos de asistencia incompatibles. Alerta de oficiales omitida.');
    }
  }
  return raids.filter(raid => raid.present_size < 20).map(raid => {
    const name = raid.instance.replace(/[\\*_`~|<>@\r\n]/g, '').slice(0, 150);
    return {
      id: raid.id,
      content: `⚠️ **Raid de hoy: faltan confirmados**\n${name} · ${date} a las ${raid.start_time} · Evento #${raid.id}\n**${raid.present_size}/20 confirmados** en WoWAudit. Faltan **${20 - raid.present_size}** para llegar a 20.`
    };
  });
}

async function sendOfficerAlerts(guild, channelId, raids, date) {
  const alerts = officerAlertsFor(raids, date);
  if (!alerts.length) return;
  const channel = await guild.channels.fetch(channelId);
  if (!channel?.isTextBased() || typeof channel.send !== 'function') throw new Error('Canal de oficiales no disponible para las alertas de raid.');
  for (const alert of alerts) {
    await channel.send({ content: alert.content, allowedMentions: { parse: [] } });
  }
}

// One calendar check for both channels. A full raid still needs its cauldrons.
export async function sendDailyRaidAlerts(guild, {
  apiKey, channelId, timeZone, now = Date.now(), fetcher = fetch, getAssignments, getLinks
}) {
  if (!channelId && !getAssignments) return;
  if (!apiKey?.trim()) {
    console.warn('Avisos de raid y calderos omitidos. Falta WOWAUDIT_API_KEY.');
    return;
  }

  const date = guildDate(timeZone, now);
  const payload = await auditGet('/v1/raids', apiKey.trim(), fetcher);
  const raids = activeRaidsForDate(payload, date);
  if (!raids.length) {
    console.log(`Sin raid activa en WoWAudit el ${date}. Se omiten los avisos de calderos.`);
    return;
  }

  if (channelId) {
    try {
      await sendOfficerAlerts(guild, channelId, raids, date);
    } catch (error) {
      console.error('Falló la alerta diaria de confirmados WoWAudit:', error.message);
    }
  }
  // Read the latest assignments after any network waits, once per day even for multiple raids.
  const weekday = getGuildWeekday(timeZone, now);
  const assignments = getAssignments?.(guild.id);
  if (!assignments?.some(item => item.weekday === weekday)) return;
  const report = await sendDailyCauldronReminders(guild, assignments, getLinks(guild.id), weekday);
  console.log(`Avisos de calderos ${weekday}: ${report.sent} enviados · ${report.skipped} omitidos.`);
}

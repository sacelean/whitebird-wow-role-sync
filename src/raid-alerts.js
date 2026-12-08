import { auditGet } from './wowaudit.js';

export function guildDate(timeZone, now = Date.now()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(now).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

// Official GET /v1/raids contract, checked 2026-12-08 at wowaudit.com/api.
// present_size counts confirmed signups, not encounter selections or total_size.
export function buildRaidAlerts(payload, date) {
  const invalid = () => { throw new Error('WoWAudit: respuesta de eventos incompatible; alerta cancelada.'); };
  if (!Array.isArray(payload?.raids)) invalid();
  const events = new Map();
  for (const raid of payload.raids) {
    if (!raid || !Number.isSafeInteger(raid.id) || raid.id <= 0 ||
        typeof raid.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raid.date)) invalid();
    if (raid.date !== date) continue;
    if (typeof raid.status !== 'string') invalid();
    const status = raid.status.toLowerCase();
    if (status === 'cancelled' || status === 'canceled') continue;
    if (!['planned', 'locked'].includes(status) ||
        !Number.isSafeInteger(raid.present_size) || raid.present_size < 0 ||
        typeof raid.start_time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(raid.start_time) ||
        typeof raid.instance !== 'string') invalid();
    if (events.has(raid.id) && JSON.stringify(events.get(raid.id)) !== JSON.stringify(raid)) invalid();
    events.set(raid.id, raid);
  }
  return [...events.values()].filter(raid => raid.present_size < 20).map(raid => {
    const name = raid.instance.replace(/[\\*_`~|<>@\r\n]/g, '').slice(0, 150);
    return {
      id: raid.id,
      content: `⚠️ **Raid de hoy: faltan confirmados**\n${name} · ${date} a las ${raid.start_time} · Evento #${raid.id}\n**${raid.present_size}/20 confirmados** en WoWAudit. Faltan **${20 - raid.present_size}** para llegar a 20.`
    };
  });
}

export async function sendDailyRaidAlerts(guild, { apiKey, channelId, timeZone, now = Date.now(), fetcher = fetch }) {
  if (!apiKey?.trim() || !channelId) return;
  const payload = await auditGet('/v1/raids', apiKey.trim(), fetcher);
  const alerts = buildRaidAlerts(payload, guildDate(timeZone, now));
  if (!alerts.length) return;
  const channel = await guild.channels.fetch(channelId);
  if (!channel?.isTextBased() || typeof channel.send !== 'function') throw new Error('Canal de oficiales no disponible para las alertas de raid.');
  for (const alert of alerts) {
    await channel.send({ content: alert.content, allowedMentions: { parse: [] } });
  }
}

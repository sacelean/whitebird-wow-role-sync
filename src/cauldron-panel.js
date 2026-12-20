import { cauldronSlots, raidDays } from './cauldrons.js';

export function renderCauldronSchedule(assignments, alchemyRoleId) {
  if (!/^\d{15,22}$/.test(String(alchemyRoleId || ''))) {
    throw new Error('Configura el rol de Alquimista como "Alchemy" en WOW_PROFESSION_ROLE_IDS para mencionarlo en el reparto.');
  }
  const byDay = new Map(assignments.map((item) => [`${item.weekday}:${item.cauldron_type}`, item.character_name?.trim()]));
  const lines = ['📦 **REPARTO DE CALDEROS** 📦', `<@&${alchemyRoleId}>`];
  const days = [];
  let hasSecond = false;
  for (const [key, label] of Object.entries(raidDays)) {
    const first = byDay.get(`${key}:potis`);
    const second = byDay.get(`${key}:potis2`);
    const flasks = byDay.get(`${key}:frascos`);
    if (!first && !second && !flasks) continue;
    days.push('', `🗓️ **${label}**`);
    if (first) days.push(`🧪 ${second ? cauldronSlots.potis.label : 'Potis'}: ${first}`);
    if (second) {
      hasSecond = true;
      days.push(`🧪 ${cauldronSlots.potis2.label}: ${second}`);
    }
    if (flasks) days.push(`🧴 ${cauldronSlots.frascos.label}: ${flasks}`);
  }
  if (!days.length) return [...lines, '', 'Todavía no hay calderos asignados.'].join('\n');
  lines.push(...days, '');
  if (hasSecond) lines.push(cauldronSlots.potis2.timing);
  lines.push('⚠️ Recordad tener los calderos preparados antes de la raid para evitar prisas de última hora. ¡Gracias por colaborar! 💜');
  return lines.join('\n');
}

export async function updateCauldronPanel(guild, { getPanel, getAssignments, setPanel, alchemyRoleId, refreshOnly = false }) {
  const panel = getPanel(guild.id);
  if (!panel) return false;
  const channel = await guild.channels.fetch(panel.channel_id).catch(() => null);
  if (!channel?.isTextBased()) return false;
  let message = await channel.messages.fetch(panel.message_id).catch(() => null);
  if (refreshOnly && !message) return false;
  const content = renderCauldronSchedule(getAssignments(guild.id), alchemyRoleId);
  if (message) {
    if (refreshOnly && message.content === content) return true;
    try {
      await message.edit({ content, allowedMentions: { parse: [] } });
      return true;
    } catch (error) {
      // Discord.js can return a deleted message from cache; recover from the stale saved ID.
      if (error.code !== 10008) throw error;
      if (refreshOnly) return false;
    }
  }
  message = await channel.send({ content, allowedMentions: { parse: [] } });
  setPanel(guild.id, channel.id, message.id);
  return true;
}

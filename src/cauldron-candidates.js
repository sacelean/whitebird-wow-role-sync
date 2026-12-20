import { ActionRowBuilder, PermissionFlagsBits, StringSelectMenuBuilder } from 'discord.js';
import { cauldronSlots, dutiesFor, findCauldronAssignee, raidDays } from './cauldrons.js';

export const pickerPrefix = 'wow-calderos:';

export async function checkCandidateRoles(guild, { rosterRoleId, professionRoles }) {
  if (!rosterRoleId) return 'Configura `WOW_ROSTER_ROLE_ID` para buscar alquimistas del roster.';
  if (!professionRoles.Alchemy) return 'Configura `Alchemy` en `WOW_PROFESSION_ROLE_IDS` para buscar alquimistas.';
  const roles = await guild.roles.fetch();
  if (!roles.has(rosterRoleId) || !roles.has(professionRoles.Alchemy)) {
    return 'No encuentro los roles de Roster y Alquimia. Revisa los IDs configurados en el bot.';
  }
}

// Fetch individual linked members over REST. The bot only uses the Guilds intent.
export async function canCoverCauldron(guild, link, { rosterRoleId, professionRoles }) {
  const member = await guild.members.fetch({ user: link.user_id, force: true });
  if (member.user.bot || !member.roles.cache.has(rosterRoleId) || !member.roles.cache.has(professionRoles.Alchemy)) return false;
  const channel = await guild.channels.fetch(link.raider_channel_id);
  return Boolean(channel?.isTextBased() && channel.permissionsFor(guild.members.me ?? await guild.members.fetchMe())
    ?.has(PermissionFlagsBits.ViewChannel | PermissionFlagsBits.SendMessages));
}

export async function findCandidates(guild, config, links, assignments, weekday) {
  const candidates = [];
  let failed = 0;
  const eligible = [];
  for (const link of links) {
    if (!findCauldronAssignee(links, link.character_name)) continue;
    const duties = dutiesFor(assignments, link);
    if (weekday ? duties.some((item) => item.weekday === weekday) : duties.length) continue;
    eligible.push({ link, duties });
  }
  for (let i = 0; i < eligible.length; i += 4) {
    await Promise.all(eligible.slice(i, i + 4).map(async (candidate) => {
      try {
        if (await canCoverCauldron(guild, candidate.link, config)) candidates.push(candidate);
      } catch (error) {
        // Unknown Member means the user left Discord. Other API failures make the list partial.
        if (error.code !== 10007) failed++;
      }
    }));
  }
  candidates.sort((a, b) => a.duties.length - b.duties.length ||
    a.link.character_name.localeCompare(b.link.character_name, 'es'));
  return { candidates, failed };
}

function dutySummary(duties) {
  if (!duties.length) return 'Sin turno semanal';
  const days = Object.keys(raidDays).filter((day) => duties.some((duty) => duty.weekday === day));
  return 'Ya cubre ' + days.map((day) => raidDays[day].toLowerCase()).join(', ');
}

// Keep the menu tied to the exact days the officer saw, including changes with the same workload.
export function dutyDays(duties) {
  return Object.keys(raidDays).map((day) => duties.filter((item) => item.weekday === day).length).join('');
}

export function candidatePages({ candidates, failed }, { weekday, type, current, officerId }) {
  const title = type ? `**${raidDays[weekday]} · ${cauldronSlots[type].label}**\nResponsable actual · ${current || 'Sin asignar'}`
    : weekday ? `**Alquimistas sin turno el ${raidDays[weekday].toLowerCase()}**` : '**Alquimistas sin turno semanal**';
  const pages = [];
  // A page fits in a Discord message and one select menu, even with long mentions.
  for (let i = 0; i < Math.max(1, candidates.length); i += 20) {
    const group = candidates.slice(i, i + 20);
    const lines = [title];
    if (failed) lines.push(`⚠️ Lista parcial. Vinculaciones sin comprobar · ${failed}`);
    if (!group.length) lines.push('No he encontrado alquimistas disponibles con ambos roles, main único y canal Raider accesible.');
    let lastGroup;
    for (const { link, duties } of group) {
      const heading = duties.length ? 'Con turno en otros días' : 'Sin turno semanal';
      if (weekday && lastGroup !== heading) lines.push('', `**${heading}**`);
      lastGroup = heading;
      lines.push(`• ${link.character_name} · <@${link.user_id}>${duties.length ? ' · ' + dutySummary(duties) : ''}`);
    }
    const components = [];
    if (group.length && type) {
      lines.push('', 'Al elegir a alguien cambiarás el reparto semanal y se actualizará el panel.');
      const menu = new StringSelectMenuBuilder()
        .setCustomId(`${pickerPrefix}${officerId}:${weekday}:${type}:${current || ''}`)
        .setPlaceholder(`Asignar ${cauldronSlots[type].label} · ${raidDays[weekday]}`)
        .addOptions(group.map(({ link, duties }) => ({
          label: link.character_name,
          description: dutySummary(duties),
          value: `${link.user_id}:${link.character_name}:${dutyDays(duties)}`
        })));
      components.push(new ActionRowBuilder().addComponents(menu));
    } else if (group.length) {
      lines.push('', 'Usa `/calderos-asignar` sin usuario para elegir en el desplegable.');
    }
    pages.push({ content: lines.join('\n'), components, allowedMentions: { parse: [] } });
  }
  return pages;
}

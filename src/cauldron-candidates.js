import { ActionRowBuilder, PermissionFlagsBits, StringSelectMenuBuilder } from 'discord.js';
import { cauldronSlots, coversSlot, dutiesFor, findCauldronAssignee, raidDays, weeklyCauldronLimit } from './cauldrons.js';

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

export async function findCandidates(guild, config, links, assignments, weekday, type) {
  const candidates = [];
  let failed = 0;
  const eligible = [];
  for (const link of links) {
    if (!findCauldronAssignee(links, link.character_name)) continue;
    const duties = dutiesFor(assignments, link);
    if (duties.length >= weeklyCauldronLimit || coversSlot(duties, weekday, type)) continue;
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
    Number(a.duties[0]?.weekday === weekday) - Number(b.duties[0]?.weekday === weekday) ||
    a.link.character_name.localeCompare(b.link.character_name, 'es'));
  return { candidates, failed };
}

function dutySummary(duties) {
  if (!duties.length) return 'Sin turno semanal';
  const { weekday, cauldron_type } = duties[0];
  return `Ya cubre el ${(raidDays[weekday] || weekday).toLowerCase()} (${cauldronSlots[cauldron_type]?.label || cauldron_type})`;
}

// Invalidate a menu if the day or cauldron shown to the officer has changed.
export function dutyKey(duties) {
  return duties.map((item) => `${item.weekday}-${item.cauldron_type}`).join(',') || 'free';
}

export function candidatePages({ candidates, failed }, { weekday, type, current, officerId }) {
  const title = type ? `**${raidDays[weekday]} · ${cauldronSlots[type].label}**\nResponsable actual · ${current || 'Sin asignar'}`
    : weekday ? `**Alquimistas disponibles el ${raidDays[weekday].toLowerCase()}**` : '**Alquimistas disponibles esta semana**';
  const pages = [];
  // A page fits in a Discord message and one select menu, even with long mentions.
  for (let i = 0; i < Math.max(1, candidates.length); i += 20) {
    const group = candidates.slice(i, i + 20);
    const lines = [title];
    if (failed) lines.push(`⚠️ Lista parcial. Vinculaciones sin comprobar · ${failed}`);
    if (!group.length) lines.push(`No he encontrado alquimistas disponibles. El máximo es de ${weeklyCauldronLimit} calderos por semana.`);
    let lastGroup;
    for (const { link, duties } of group) {
      const heading = !duties.length ? 'Sin turno semanal'
        : duties[0].weekday === weekday ? 'Ya cubren un caldero ese día' : 'Pueden cubrir un segundo turno';
      if (lastGroup !== heading) lines.push('', `**${heading} · ${duties.length}/${weeklyCauldronLimit}**`);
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
          description: `${duties.length}/${weeklyCauldronLimit} · ${dutySummary(duties)}`,
          value: `${link.user_id}:${link.character_name}:${dutyKey(duties)}`
        })));
      components.push(new ActionRowBuilder().addComponents(menu));
    } else if (group.length) {
      lines.push('', 'Usa `/calderos-asignar` sin usuario para elegir en el desplegable.');
    }
    pages.push({ content: lines.join('\n'), components, allowedMentions: { parse: [] } });
  }
  return pages;
}

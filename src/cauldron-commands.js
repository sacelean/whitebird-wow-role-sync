import { MessageFlags } from 'discord.js';
import { getCauldronAssignments, getWowLink, getWowLinks, removeCauldronAssignment, setCauldronAssignment } from './database.js';
import { cauldronSlots, dutiesFor, findCauldronAssignee, raidDays, weeklyCauldronLimit } from './cauldrons.js';
import { candidatePages, canCoverCauldron, checkCandidateRoles, dutyKey, findCandidates } from './cauldron-candidates.js';

const privateReply = { flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } };
const stale = 'El reparto o la vinculación ha cambiado. Vuelve a abrir `/calderos-asignar` para ver las opciones actuales.';

function currentOwner(assignments, weekday, type) {
  return assignments.find((item) => item.weekday === weekday && item.cauldron_type === type)?.character_name;
}

async function showCandidates(interaction, config, weekday, type) {
  const { guild } = interaction;
  const error = await checkCandidateRoles(guild, config);
  if (error) return interaction.editReply(error);
  const assignments = getCauldronAssignments(guild.id);
  const result = await findCandidates(guild, config, getWowLinks(guild.id), assignments, weekday);
  const pages = candidatePages(result, {
    weekday, type, current: currentOwner(assignments, weekday, type), officerId: interaction.user.id
  });
  await interaction.editReply(pages[0]);
  for (const page of pages.slice(1)) await interaction.followUp({ ...privateReply, ...page });
}

export async function handleCauldronCommand(interaction, { getConfig, updatePanel }) {
  const { guild, commandName } = interaction;
  const choosing = interaction.isStringSelectMenu();
  let weekday, type, target, previous, expectedName, expectedDuties;
  if (choosing) {
    const [, officerId, day, slot, owner] = interaction.customId.split(':');
    if (officerId !== interaction.user.id) return interaction.reply({ ...privateReply, content: 'Abre tu propio selector con `/calderos-asignar`.' });
    await interaction.deferUpdate();
    weekday = day;
    type = slot;
    previous = owner;
    [target, expectedName, expectedDuties] = interaction.values[0].split(':');
  } else {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    weekday = interaction.options.getString('dia');
    type = interaction.options.getString('tipo');
    target = interaction.options.getUser('usuario')?.id;
  }

  const reply = (content) => interaction.editReply({ content, components: [], allowedMentions: { parse: [] } });
  const listing = commandName === 'calderos-disponibles';
  const removing = commandName === 'calderos-quitar';
  if ((!listing || weekday) && !Object.hasOwn(raidDays, weekday)) return reply('Elige un día de raid de lunes a jueves.');
  if (!listing && !Object.hasOwn(cauldronSlots, type)) return reply('Elige Potis 1, Potis 2 o Frascos.');

  if (listing || (!choosing && !removing && !target)) {
    try {
      return await showCandidates(interaction, getConfig(), weekday, type);
    } catch (error) {
      console.error('Error al consultar alquimistas:', error.message);
      return reply('No he podido consultar los alquimistas. Revisa los roles configurados y el acceso del bot a Discord.');
    }
  }

  let checkedLink;
  if (choosing) {
    checkedLink = getWowLink(guild.id, target);
    if (!checkedLink?.raider_channel_id || checkedLink.character_name !== expectedName) return reply(stale);
    try {
      const config = getConfig();
      const error = await checkCandidateRoles(guild, config);
      if (error) return reply(error);
      if (!await canCoverCauldron(guild, checkedLink, config)) {
        return reply('Ese miembro ya no cumple los requisitos. Comprueba los roles de Roster y Alquimia y su canal Raider.');
      }
    } catch {
      return reply('No he podido verificar los roles o el canal Raider. Se mantiene el reparto anterior.');
    }
  }

  // Read again after the Discord requests. Do not yield between checking and saving a choice.
  const assignments = getCauldronAssignments(guild.id);
  const current = currentOwner(assignments, weekday, type);
  const label = `**${raidDays[weekday]} · ${cauldronSlots[type].label}**`;
  let result;
  if (removing) {
    if (!current) return reply(`${label} ya estaba sin asignar.`);
    removeCauldronAssignment(guild.id, weekday, type);
    result = `${label} · Se ha quitado el turno de **${current}**.`;
  } else {
    const links = getWowLinks(guild.id);
    const link = links.find((item) => item.user_id === target);
    if (!link || !findCauldronAssignee(links, link.character_name)) {
      return reply('El usuario necesita un main con nombre único y un canal Raider vinculado.');
    }
    const duties = dutiesFor(assignments, link);
    if (choosing && ((current || '') !== previous || link.character_name !== expectedName ||
      link.raider_channel_id !== checkedLink.raider_channel_id || dutyKey(duties) !== expectedDuties)) return reply(stale);
    const sameDay = duties.find((item) => item.weekday === weekday);
    if (sameDay?.cauldron_type === type) return reply(`${label} ya está asignado a **${link.character_name}**.`);
    if (sameDay) return reply(`**${link.character_name}** ya lleva **${cauldronSlots[sameDay.cauldron_type].label}** ese día. Elige a otra persona.`);
    if (duties.length >= weeklyCauldronLimit) {
      return reply(`**${link.character_name}** ya ha alcanzado el máximo de ${weeklyCauldronLimit} calderos semanales. Elige a otra persona o libera uno de sus turnos.`);
    }
    setCauldronAssignment(guild.id, weekday, type, link.character_name);
    result = `${label} · ${current ? current + ' → ' : ''}**${link.character_name}**. Turnos semanales · ${duties.length + 1}/${weeklyCauldronLimit}.`;
  }

  let updated = false;
  try {
    updated = await updatePanel(guild);
  } catch (error) {
    console.error('No se pudo actualizar el reparto público de calderos:', error.message);
  }
  return reply(result + (updated ? ' Panel actualizado.' : ' Cambio guardado. Usa `/calderos-publicar` para actualizar el panel.'));
}

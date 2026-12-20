import 'dotenv/config';
import { ChannelType, REST, Routes, SlashCommandBuilder } from 'discord.js';
import { cauldronSlots, raidDays } from './cauldrons.js';

const token = process.env.DISCORD_TOKEN;
const clientId = process.env.DISCORD_CLIENT_ID;
const guildId = process.env.DISCORD_GUILD_ID;
if (!token || !clientId || !guildId) throw new Error('Configura DISCORD_TOKEN, DISCORD_CLIENT_ID y DISCORD_GUILD_ID en .env.');

const dayOption = (option) => option.setName('dia').setDescription('Día de raid')
  .addChoices(...Object.entries(raidDays).map(([value, name]) => ({ name, value })));
const slotOption = (option) => option.setName('tipo').setDescription('Caldero del reparto semanal').setRequired(true)
  .addChoices(...Object.entries(cauldronSlots).map(([value, { label }]) => ({ name: label, value })));

const commands = [
  new SlashCommandBuilder()
    .setName('equipo-comprobar')
    .setDescription('Comprueba encantamientos y gemas de un usuario (oficiales)')
    .addUserOption(option => option.setName('usuario').setDescription('Miembro vinculado que comprobar').setRequired(true))
    .addBooleanOption(option => option.setName('enviar').setDescription('Enviar el aviso real al canal Raider (por defecto: no)')),

  new SlashCommandBuilder()
    .setName('informe-raiders')
    .setDescription('Publica o actualiza la tabla semanal de raiders (oficiales)')
    .addChannelOption(option => option.setName('canal').setDescription('Canal del informe de raiders').addChannelTypes(ChannelType.GuildText).setRequired(false)),
  new SlashCommandBuilder()
    .setName('bis-proponer')
    .setDescription('Propone al raider una lista BIS para que la acepte o rechace (oficiales)')
    .addUserOption(option => option.setName('raider').setDescription('Raider vinculado cuyo canal recibirá la propuesta').setRequired(true))
    .addStringOption(option => option.setName('actividad').setDescription('Tipo de equipamiento que debe incluir la lista').setRequired(true).addChoices(
      { name: 'General', value: 'overall' }, { name: 'Raid', value: 'raid' }, { name: 'Mítico+', value: 'mythic_plus' }
    )),
  new SlashCommandBuilder()
    .setName('vinculacion-asignar')
    .setDescription('Vincula un usuario de Discord con su personaje main (oficiales)')
    .addUserOption((option) => option.setName('usuario').setDescription('Miembro de Discord').setRequired(true))
    .addStringOption((option) => option.setName('personaje').setDescription('Nombre del personaje').setRequired(true))
    .addStringOption((option) => option.setName('reino').setDescription('Reino del personaje').setRequired(true)),
  new SlashCommandBuilder()
    .setName('vinculacion-quitar')
    .setDescription('Quita la vinculación de WoW de un usuario (oficiales)')
    .addUserOption((option) => option.setName('usuario').setDescription('Miembro de Discord').setRequired(true)),
  new SlashCommandBuilder()
    .setName('sincronizacion-ejecutar')
    .setDescription('Sincroniza los roles de rango y profesión (oficiales)'),
  new SlashCommandBuilder()
    .setName('sincronizacion-usuario')
    .setDescription('Sincroniza solo a un usuario vinculado (oficiales)')
    .addUserOption((option) => option.setName('usuario').setDescription('Miembro de Discord').setRequired(true)),
  new SlashCommandBuilder()
    .setName('auditoria-revisar')
    .setDescription('Comprueba vínculos, roles, roster, canales y calderos (oficiales)'),
  new SlashCommandBuilder()
    .setName('historial-cambios')
    .setDescription('Muestra los últimos cambios de roles hechos por el bot (oficiales)')
    .addUserOption((option) => option.setName('usuario').setDescription('Filtrar por miembro').setRequired(false))
    .addIntegerOption((option) => option.setName('limite').setDescription('Número de cambios (1–25)').setMinValue(1).setMaxValue(25).setRequired(false)),
  new SlashCommandBuilder()
    .setName('vinculacion-listar')
    .setDescription('Muestra vinculaciones guardadas y personajes sin vincular (oficiales)'),
  new SlashCommandBuilder()
    .setName('calderos-asignar')
    .setDescription('Asigna un caldero semanal o elige entre los alquimistas disponibles (oficiales)')
    .addStringOption((option) => dayOption(option).setRequired(true))
    .addStringOption(slotOption)
    .addUserOption((option) => option.setName('usuario').setDescription('Deja este campo vacío para elegir un alquimista del roster')),
  new SlashCommandBuilder()
    .setName('calderos-disponibles')
    .setDescription('Lista en privado los alquimistas del roster sin turno semanal o libres ese día (oficiales)')
    .addStringOption(dayOption),
  new SlashCommandBuilder()
    .setName('calderos-quitar')
    .setDescription('Quita una asignación semanal y actualiza el reparto público (oficiales)')
    .addStringOption((option) => dayOption(option).setRequired(true))
    .addStringOption(slotOption),
  new SlashCommandBuilder()
    .setName('calderos-publicar')
    .setDescription('Publica o mueve el mensaje de reparto de calderos (oficiales)')
    .addChannelOption((option) => option.setName('canal').setDescription('Canal de crafteos donde publicar el reparto').setRequired(true).addChannelTypes(ChannelType.GuildText)),
  new SlashCommandBuilder()
    .setName('calderos-ver')
    .setDescription('Muestra el reparto actual de calderos de forma privada (oficiales)'),
].map((command) => command.toJSON());

const rest = new REST({ version: '10' }).setToken(token);
await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body: commands });
console.log(`Comandos registrados en el servidor ${guildId}.`);

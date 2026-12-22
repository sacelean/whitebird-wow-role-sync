export const raidDays = {
  monday: 'Lunes', tuesday: 'Martes', wednesday: 'Miércoles', thursday: 'Jueves'
};

export const weeklyCauldronLimit = 2;

// Keep the original SQLite keys for existing schedules and read-only consumers.
export const cauldronSlots = {
  potis: { label: 'Potis 1', reminder: 'caldero de pociones' },
  potis2: {
    label: 'Potis 2',
    reminder: 'segundo caldero de pociones',
    timing: '⏳ **Potis 2** se pone a mitad del combate, cuando se agoten las pociones del caldero principal.'
  },
  frascos: { label: 'Frascos', reminder: 'caldero de frascos' }
};

const characterKey = (name) => String(name || '').normalize('NFC').toLocaleLowerCase('es-ES').replace(/\s+/g, '');

export function findCauldronAssignee(links, characterName) {
  const key = characterKey(characterName);
  const matches = links.filter((link) => characterKey(link.character_name) === key);
  return matches.length === 1 && matches[0].raider_channel_id ? matches[0] : null;
}

export function dutiesFor(assignments, link) {
  const name = characterKey(link.character_name);
  return assignments.filter((item) => characterKey(item.character_name) === name);
}

export function coversSlot(duties, weekday, type) {
  return duties.some((item) => item.weekday === weekday && item.cauldron_type === type);
}

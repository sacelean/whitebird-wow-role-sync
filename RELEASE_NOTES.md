# Release notes — Whitebird WoW Role Sync

## 2026-12-22 · Avisos de calderos solo los días de raid

- A las 22:00 el bot comprueba el calendario de WoWAudit. Si ese día no hay raid o se ha cancelado, se mantienen los turnos semanales y se omiten los recordatorios.
- Si te toca **Potis 2**, llévalo preparado y ponlo a mitad del combate, cuando se agoten las pociones del caldero principal. Verás esta indicación en el reparto y en tu aviso.

## 2026-12-20 · Hasta dos calderos por semana

- Cada alquimista puede cubrir hasta dos calderos por semana, incluso el mismo día. Si llevas las dos potis o combinas potis y frascos en una misma raid, recibirás un único aviso con los dos encargos. Se mantienen los turnos actuales.
- `/calderos-disponibles` y el selector de oficiales muestran primero a quienes no tienen turno (0/2) y después a quienes pueden asumir un segundo (1/2). Al llegar a 2/2, vuelven a aparecer cuando se libera uno de sus turnos.

## 2026-12-20 · Segundo caldero de potis y relevos

- Los días que haga falta podremos repartir dos calderos de potis y uno de frascos entre tres personas. El reparto solo muestra los calderos con responsable y oculta los días vacíos. Se mantienen los turnos actuales y los avisos de las 22:00 en cada canal Raider.
- Los oficiales pueden usar `/calderos-disponibles` para consultar qué alquimistas del roster están libres. Con `/calderos-asignar` sin usuario se puede elegir un relevo en privado. Para volver a un solo caldero de potis, basta con quitar el turno **Potis 2** con `/calderos-quitar`.

## 2026-11-15 · Protección de nuevos reclutas

- Si un Recluta falta del roster de Blizzard, se conservan sus roles y canal durante 24 horas desde la primera ausencia detectada, incluso tras reiniciar. Pasado el plazo, la siguiente sincronización comprueba su perfil antes de aplicar Viajante. Si reaparece en el roster, se cancela la espera.

## 2026-11-12 · Doble comprobación antes de retirar roles

- Si un personaje falta en el roster de la guild, la sincronización consulta su perfil de Blizzard antes de retirarle roles por salida de la hermandad. Si sigue en la guild o no se puede verificar, conserva los roles y el canal e informa del motivo.

## 2026-11-08 · Auditoría de equipo, cambios de main y roles de roster

- Los avisos de equipo incluyen los encantamientos de baja calidad detectados por WoWAudit, indicando las piezas afectadas. Si no se pueden verificar, se informa del problema y se mantienen los avisos de encantamientos ausentes y huecos de gema vacíos.
- `/equipo-comprobar` muestra las incidencias en el diagnóstico privado incluso cuando el usuario no tiene un canal Raider asociado.
- Al cambiar el main de una cuenta vinculada, el bot renombra de inmediato su canal Raider y publica allí el personaje anterior, el nuevo y el cambio de nombre del canal. Si hay problemas con el canal o sus permisos, los indica en la respuesta privada.
- Al salir de la guild o dejar de cumplir el rango requerido para el rol `roster`, la sincronización retira también los roles de combate gestionables (**Tankes**, **Healers** y **DPS**), aunque WoWAudit no esté disponible. `/vinculacion-quitar` también los retira cuando elimina el rol de roster.

## 2026-11-02 · Roles de combate y avisos por especialización

- Nuevo comando de oficiales `/equipo-comprobar usuario` para revisar en privado encantamientos, gemas y coincidencia de roles. Con `enviar:true`, envía el aviso real al canal Raider mencionando al usuario; sin esa opción solo muestra el diagnóstico.

- La sincronización manual y automática actualiza los roles **Tankes**, **Healers** y **DPS** según el rol de raid del personaje en WoWAudit. Requiere `WOWAUDIT_API_KEY` y un único rol de cada nombre en Discord, situado por debajo del bot. Si no se puede determinar el rol, se conservan los roles actuales y se registra el motivo.
- Los avisos de encantamientos y gemas solo se comprueban cuando la especialización del equipo guardado en WoWAudit coincide con el rol de raid. Si no coincide o no se puede identificar, se omite el aviso y se registra el motivo; por ejemplo, un healer con especialización Shadow no recibe avisos.

## 2026-11-01 · Rol conjunto roster

- Añadida sincronización opcional del rol `roster` para mencionar conjuntamente a los miembros vinculados con el rango mínimo de Blizzard configurado o uno superior (`WOW_ROSTER_MIN_RANK`, por defecto 4: incluye del 0 al 4).
- El rol se retira al bajar del rango mínimo configurado, salir de la guild o quitar la vinculación. Requiere configurar el ID del nuevo rol en el servidor.

## 2026-11-01 · Ajuste visual de la tabla de raiders

- Recuperada la línea de separación entre la cabecera y los datos.
- Retirada la lista de canales Raider para mantener el informe centrado en una única tabla alineada, sin embed ni paginación.

## 2026-11-01 · Informe de raiders y felicitaciones de ascenso

- El informe de raiders sustituye al informe separado de loot. Se publica en un único mensaje sin embed ni paginación, con una tabla alineada y los enlaces a los canales Raider aparecen debajo, numerados según las filas, para evitar saltos de línea dentro de la tabla.
- Nuevo selector para ordenar por loot, iLvl o nombre, en sentido ascendente o descendente. Los oficiales pueden cambiar el orden del mensaje compartido; se conserva tras reinicios y futuras actualizaciones.
- Se mantiene el mensaje y el destino de raiders y se retiran las tablas antiguas del informe de loot. Los mensajes de loot ya publicados se pueden borrar manualmente.

- Nueva felicitación en el canal personal cuando el bot sincroniza el ascenso de Recluta a Raider: recuerda la asistencia por defecto en WoWAudit y las reparaciones de guild cuando se activen. El aviso se guarda para evitar duplicados.

## 2026-10-25 · Actualización de seguridad

### Cambios

- Actualizada la imagen base a Node.js **22.23.4** (node:22.23.4-bookworm-slim), que incluye las correcciones de seguridad publicadas el 21 de octubre de 2026, incluida **CVE-2026-111497** en el decodificador Brotli.
- No cambia el comportamiento funcional del bot.


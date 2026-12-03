# Manual de Mantenimiento — Aplicación Final en Producción

| Campo                | Valor                                                                   |
| -------------------- | ----------------------------------------------------------------------- |
| Proyecto             | Munchinking League                                                      |
| Documento            | Manual de Mantenimiento y Operación de la Aplicación Final (Producción) |
| Archivo              | `docs/13-manual-mantenimiento-final.md`                                 |
| Versión              | 1.0                                                                     |
| Estado               | MODELO OPERATIVO DE PRODUCCIÓN                                          |
| Fecha de elaboración | 03/12/2026                                                              |
| Entornos cubiertos   | Local + Staging (`develop`) + Producción (`main`)                       |

---

## 1. Arquitectura Operativa de la Aplicación Final

Una vez completado el `docs/11-manual-puesta-a-produccion.md`, **Munchinking League** opera con **dos entornos aislados en Cloudflare** sobre la cuenta `a52f8faa52b90e8b6ae1c7f856388cbf`, sin servidores permanentes y con coste 0 € en plan Free:

| Capa | Staging (`develop`) | Producción (`main`) |
| --- | --- | --- |
| Frontend (Cloudflare Pages) | `https://develop.munchinking-league.pages.dev` | `https://munchinking-league.pages.dev` *(o dominio propio)* |
| Proxy mismo origen `/trpc/*` | Pages Function → Service Binding `API` → `munchinking-api-staging` | Pages Function → Service Binding `API` → `munchinking-api` |
| Backend Worker API | `munchinking-api-staging` | `munchinking-api` |
| Base de datos D1 | `munchinking-db-staging` (`eef4f9a3-e406-4dd1-8b93-54abe2882dff`) | `munchinking-db` *(UUID real en `wrangler.toml`)* |
| Cron calendario LaLiga | `30 6 * * MON` (lunes 06:30 UTC) | `30 6 * * MON` (lunes 06:30 UTC) |
| Cron reparto semanal | `0 7 * * MON` (lunes 07:00 UTC) | `0 7 * * MON` (lunes 07:00 UTC) |
| Imágenes de cartas | 33 `.webp` versionados en Pages (`apps/web/dist/assets/`) | 33 `.webp` versionados en Pages (`apps/web/dist/assets/`) |
| Cuota Crons Free Tier | 2 de 5 | 2 de 5 (**Total: 4 de 5 usados**) |

### Principios inviolables de mantenimiento en Producción

1. **Nada entra a `main` sin haber pasado por `develop`, CI verde y validación en Staging.**
2. **Las migraciones D1 son siempre aditivas y versionadas** (`db/migrations/000N_*.sql`). Nunca editar ni borrar migraciones ya aplicadas.
3. **Respaldo obligatorio antes de cualquier migración o corrección SQL en producción** (`wrangler d1 export`).
4. **Orden inalterable de despliegue:** `1. Migraciones D1` → `2. Worker API` → `3. Frontend Pages`.
5. **Toda lógica de negocio, azar, autorizaciones y validaciones reside en el servidor (`packages/domain` + `apps/api`).** Nunca confiar en cálculos ni validaciones exclusivas de `apps/web`.
6. **Cero secretos en Git ni OneDrive:** contraseñas, `SESSION_SECRET`, `CLOUDFLARE_API_TOKEN` y volcados SQL de producción se manejan fuera del repositorio y se borran de `$env:TEMP` tras usarlos.

---

## 2. Flujo Estándar de Cambios y Promoción (`feature/*` → `develop` → `main`)

Para **cualquier cambio** (corrección de bug, nueva funcionalidad, ajuste de carta, cambio de reglas, nueva ilustración o cambio de esquema):

### Paso A — Desarrollo y prueba local
1. Crear rama desde `develop`:
   ```powershell
   git checkout develop
   git pull origin develop
   git checkout -b feat/nombre-del-cambio   # o fix/... / art/... / chore/...
   ```
2. Aplicar el cambio siguiendo la guía correspondiente de la **Sección 3** (matriz de impacto).
3. Validar localmente:
   ```powershell
   corepack pnpm lint
   corepack pnpm typecheck
   corepack pnpm exec vitest run --maxWorkers=1
   corepack pnpm build
   ```
   *(Si se tocaron ilustraciones o scripts de cartas, validar además con `verify_card_art.py` y `unittest` en `scripts/`).*

### Paso B — Integración y prueba en Staging (`develop`)
1. Abrir PR `feat/... → develop`, comprobar que `.github/workflows/ci.yml` pasa en verde y fusionar.
2. Si existe `.github/workflows/deploy.yml`, el push a `develop` actualiza staging automáticamente. Si el despliegue es manual, ejecutar los pasos de Staging (migraciones `--env staging` → `wrangler deploy --env staging` → `wrangler pages deploy dist --branch develop`).
3. Probar la funcionalidad real en `https://develop.munchinking-league.pages.dev` (en escritorio y móvil si afecta a UI/auth/cookies).

### Paso C — Promoción a Producción (`main`)
1. **Respaldo previo de D1 Producción** (obligatorio si el cambio incluye migraciones SQL o toca lógica de datos):
   ```powershell
   $env:NODE_USE_SYSTEM_CA = '1'
   corepack pnpm exec wrangler d1 export munchinking-db --remote --env production --output="$env:TEMP\munchinking-prod-$(Get-Date -Format 'yyyyMMdd-HHmm').sql"
   ```
2. Abrir Pull Request `develop → main` con resumen del cambio, migraciones incluidas y pruebas realizadas en Staging.
3. Verificar que pasa CI y fusionar en `main`.
4. Si el despliegue es automático (`deploy.yml`), seguir la ejecución en GitHub Actions hasta verde. Si es manual:
   ```powershell
   Set-Location "c:\Users\palonspo\OneDrive - NTT DATA EMEAL\Documentos\Personal\Liga\munchinking-league"
   $env:NODE_USE_SYSTEM_CA = '1'
   git checkout main; git pull origin main
   corepack pnpm build
   corepack pnpm exec wrangler d1 migrations apply munchinking-db --remote --env production
   corepack pnpm exec wrangler deploy --env production
   Push-Location apps/web
   corepack pnpm exec wrangler pages deploy dist --project-name munchinking-league --branch main
   Pop-Location
   ```
5. Crear etiqueta semántica (`git tag -a vX.Y.Z -m "..." ; git push origin vX.Y.Z`) y verificar en vivo:
   ```powershell
   curl.exe -sS https://munchinking-league.pages.dev/trpc/health.ping
   curl.exe -i -sS https://munchinking-league.pages.dev/trpc/auth.me
   ```
   *(Debe devolver `200 ok` en `health.ping` y `401` en `auth.me` anónimo).*

---

## 3. Matriz Completa de Modificaciones (Dónde Tocar Cada Cosa)

Cualquier evolución de la aplicación final se resuelve tocando los puntos indicados en esta tabla:

| Tipo de modificación | Ficheros a modificar | Requiere migración D1 | Requiere redeploy API / Web | Pruebas mínimas |
| --- | --- | --- | --- | --- |
| **Texto, apodo o reglas de uso de una carta** | `packages/shared/src/season-cards.ts`; si cambia cara visual: regenerar `docs/muestras-cartas/cartas/*.webp` | Sí, si cambia `name`, `nickname`, `description`, `usage_rules` en `card_definition` | API + Web | `vitest`, `verify_card_art.py` |
| **Cambiar ilustración de una carta** | `docs/muestras-cartas/tintas/<slug>.svg` → `generate_card_samples.py` → `verify_card_art.py` | No | Solo Web (Pages) | `verify_card_art.py`, `scripts/test_*.py`, `pnpm build` |
| **Cambiar rareza o número de copias de una carta** | `packages/shared/src/season-cards.ts`; regenerar `.webp` | Sí: `UPDATE card_definition` + insertar o deshabilitar copias en `card_copy` **que estén en `DECK`** (nunca borrar copias en `HAND` ni con historial) | API + Web | `vitest` completo + prueba en Staging |
| **Añadir una carta nueva al catálogo** | `packages/shared/src/season-cards.ts`, `packages/domain/src/season-play.ts`, `apps/api/src/services/season-calendar.ts`, `apps/api/src/services/card-protections.ts`, tinta SVG + `.webp` | Sí: `INSERT` en `card_definition` + `N` filas en `card_copy` (`DECK`) para temporada activa | API + Web | Tests de dominio + Worker + `verify_card_art.py` |
| **Retirar/deshabilitar una carta a mitad de temporada** | `packages/shared/src/season-cards.ts` (si definitiva) o solo D1 | Sí: `UPDATE card_definition SET is_enabled = 0 WHERE slug = '...'` (las copias en mano siguen jugables/descartables sin romper historial; el reparto deja de elegir copias deshabilitadas) | API (si cambia código) | Verificar `distribution.ts` y `targeted-deal.ts` |
| **Cambiar tiradas de dados o animación** | `packages/domain/src/season-play.ts`, `apps/web/src/features/hand/RollReveal.tsx` | No | API + Web | `tests/season-play.test.ts`, `tests/roll-reveal.test.ts` |
| **Cambiar ventanas horarias o escudos** | `apps/api/src/services/season-calendar.ts`, `apps/api/src/services/card-protections.ts`, `apps/api/src/services/official-play.ts` | Solo si se añade un tipo de efecto nuevo | API | `tests/season-calendar.test.ts`, `tests/card-protections.test.ts` |
| **Cambiar lógica del reparto semanal o límite de mano** | `packages/shared/src/constants.ts`, `packages/domain/src/distribution.ts`, `apps/api/src/services/distribution.ts`, `targeted-deal.ts` | No | API + Web | `tests/distribution.test.ts`, `tests/targeted-deal-worker.test.ts` |
| **Cambiar horarios de Cron Triggers** | `wrangler.toml` (`[triggers]`) y `apps/api/src/index.ts` (`CALENDAR_SYNC_CRON`, `WEEKLY_DISTRIBUTION_CRON` deben coincidir **exactamente** con `wrangler.toml`) | No | API | `tests/official-calendar-sync.test.ts`, dry-run Wrangler |
| **Cambiar formato de mensajes de WhatsApp** | `packages/domain/src/whatsapp-template.ts`, `packages/domain/src/season-play.ts` | No (los movimientos históricos conservan el texto guardado al jugar) | API | `tests/domain.test.ts`, `tests/season-play.test.ts` |
| **Nuevo endpoint tRPC o campo en respuesta** | `packages/shared/src/schemas.ts`, `apps/api/src/services/*`, `apps/api/src/routers/*`, `docs/06-api-contract.md` | Solo si añade columnas/tablas | API (+ Web si lo consume) | Nuevo test Worker+D1 en `tests/` |
| **Nueva pantalla o cambio visual en la web** | `apps/web/src/features/*`, `apps/web/src/app/App.tsx`, CSS del módulo | No | Solo Web | `pnpm lint`, `pnpm typecheck`, `pnpm build`, prueba móvil |
| **Cambiar dominio público o CORS/Origen** | `wrangler.toml` (`APP_ORIGIN` en `[env.production.vars]`) + Custom Domain en Cloudflare Pages | No | API + Pages | Verificar cookie de login y `/trpc/health.ping` |
| **Cambiar esquema de base de datos** | `db/schema/index.ts`, nueva migración `db/migrations/000N_*.sql`, servicios afectados | Sí (obligatoria) | D1 → API → Web | Backup D1 + `db:migrate:local` + `vitest` + Staging |

> **Regla de oro para cambios compatibles en Producción (Zero-Downtime):**
> Cuando un cambio de esquema renombra o elimina una columna usada por el Worker anterior, dividirlo en **dos despliegues**:
> 1) Despliegue 1: añadir columna nueva, escribir/leer de forma compatible y desplegar API+Web.
> 2) Despliegue 2: retirar columna vieja en una migración posterior cuando ninguna versión activa la referencia.

---

## 4. Operaciones Periódicas de Producción

### 4.1 Rutina semanal (Lunes después de las 07:05 UTC)

1. Abrir `/admin → Reparto semanal`: comprobar que la semana actual (`YYYY-Www`) aparece **Ejecutado** con origen `Automático (CRON)`, revisar cuántas cartas se repartieron y si algún mánager quedó excluido por mano llena (`3/3`).
2. Abrir `/admin → Calendario`: comprobar si la jornada actual tiene hora definitiva (si el lunes aún había partidos sin horario o jornadas marcadas `outOfOrder`, ajustarla a mano cuando LaLiga publique horarios).
3. Tras terminar una jornada relevante para cartas con ventana de cierre (`Cambio de Puntuación`, `Egoísta`, `Intercambio puntuación de jugador`, expiración definitiva de `Blindaje de Cartas`): editar esa jornada en `/admin → Calendario` y cambiar su estado de `planned` a **`actual`** con la hora real de fin del último partido. Esto bloquea que el cron del lunes la vuelva a pisar.

### 4.2 Monitorización y lectura de logs en vivo

Ver los logs en tiempo real del Worker de producción (incluyendo llamadas tRPC con error y el resumen `{ inserted, updated, unchanged, skipped, outOfOrder }` del cron de calendario):

```powershell
$env:NODE_USE_SYSTEM_CA = '1'
corepack pnpm exec wrangler tail --env production --format pretty
```

Comprobar historial de despliegues y estado de D1:

```powershell
corepack pnpm exec wrangler deployments list --env production
corepack pnpm exec wrangler d1 migrations list munchinking-db --remote --env production
```

### 4.3 Copias de seguridad y mantenimiento de sesiones en D1

Se recomienda realizar un volcado mensual (y siempre antes de cada migración o cambio de temporada):

```powershell
$env:NODE_USE_SYSTEM_CA = '1'
corepack pnpm exec wrangler d1 export munchinking-db --remote --env production --output="$env:TEMP\munchinking-prod-$(Get-Date -Format 'yyyyMMdd').sql"
```

Guardar el archivo en almacenamiento cifrado privado fuera del repositorio Git y borrar la copia temporal de `$env:TEMP`.

Limpieza periódica opcional de sesiones caducadas/revocadas (mantiene la tabla `session` ligera):

```powershell
corepack pnpm exec wrangler d1 execute munchinking-db --remote --env production --command "DELETE FROM session WHERE expires_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now') OR revoked_at IS NOT NULL;"
```

### 4.4 Ciclo de vida de usuarios en Producción

- **Alta de mánager nuevo:** `/admin#altas` (crea `user` con rol `MANAGER` y `manager` en la liga). Si necesita `team_name`, ejecutar `UPDATE manager SET team_name = '...' WHERE user_id = ...`.
- **Cambio de contraseña voluntario:** el propio mánager desde `/profile`.
- **Recuperación de contraseña olvidada (por el ADMIN):**
  ```powershell
  $env:NODE_USE_SYSTEM_CA = '1'
  $HASH = node -e "const c=require('crypto');const s=c.randomBytes(16);const h=c.pbkdf2Sync(process.argv[1],s,100000,32,'sha256').toString('hex');console.log(['pbkdf2_sha256','100000',s.toString('hex'),h].join(String.fromCharCode(36)))" "ClaveTemporalUnica"
  corepack pnpm exec wrangler d1 execute munchinking-db --remote --env production --command "UPDATE user SET password_hash = '$HASH', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE username = '<usuario>'; DELETE FROM session WHERE user_id = (SELECT id FROM user WHERE username = '<usuario>');"
  ```
  Entregar la clave por canal privado y pedir al usuario que la cambie en `/profile`.
- **Baja de un mánager que abandona la liga:**
  1. Devolver al mazo las cartas que conserve en `HAND` (o desde `/admin` si procede) para no inmovilizar copias del catálogo.
  2. Desactivar su cuenta y revocar sus sesiones (nunca `DELETE FROM user` ni `DELETE FROM manager`, para preservar la integridad histórica de `card_movement` y `notification`):
  ```powershell
  corepack pnpm exec wrangler d1 execute munchinking-db --remote --env production --command "UPDATE card_copy SET location='DECK', current_manager_id=NULL WHERE current_manager_id=(SELECT id FROM manager WHERE user_id=(SELECT id FROM user WHERE username='<usuario>')) AND location='HAND'; UPDATE manager SET is_active=0 WHERE user_id=(SELECT id FROM user WHERE username='<usuario>'); UPDATE user SET is_active=0, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE username='<usuario>'; DELETE FROM session WHERE user_id=(SELECT id FROM user WHERE username='<usuario>');"
  ```
- **Nombrar un segundo administrador (o relevar comisionado):**
  ```powershell
  corepack pnpm exec wrangler d1 execute munchinking-db --remote --env production --command "UPDATE user SET role = 'ADMIN', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE username = '<nuevo_admin>';"
  ```

---

## 5. Runbook de Cambio de Temporada (p. ej. `2026/2027` → `2027/2028`)

La base de datos está diseñada multi-temporada (`season.is_active` tiene índice único parcial para garantizar como máximo una temporada activa por liga). Al finalizar una campaña y abrir la siguiente:

1. **Hacer backup completo de D1 Producción** (`wrangler d1 export munchinking-db --remote --env production ...`).
2. **Revisar cambios de reglamento de la nueva temporada:**
   - Si cambian cartas, textos, rarezas, copias o ilustraciones, actualizar primero `packages/shared/src/season-cards.ts`, `packages/domain/src/season-play.ts`, las tintas/WebPs y las pruebas; desplegar la nueva versión del código tras probarla en Staging.
   - Comprobar el nombre de la nueva temporada: debe incluir los dos años de LaLiga (p. ej. `Temporada 2027/2028`) para que `official-calendar-sync.ts` empareje automáticamente `27/28` con Biwenger.
3. **Cerrar la temporada anterior y abrir la nueva en una transacción D1:**
   ```sql
   -- Sustituir <LEAGUE_ID>, <NEW_SEASON_ID>, <NOW_ISO>
   UPDATE season SET is_active = 0 WHERE league_id = '<LEAGUE_ID>' AND is_active = 1;
   INSERT INTO season (id, league_id, name, is_active, created_at)
   VALUES ('<NEW_SEASON_ID>', '<LEAGUE_ID>', 'Temporada 2027/2028', 1, '<NOW_ISO>');
   ```
   *(El historial, movimientos, lotes y notificaciones de la temporada anterior permanecen intactos en la tabla con su `season_id` antiguo).*
4. **Sembrar las copias del mazo (`card_copy`) para la nueva temporada:**
   - Ejecutar el generador de copias de la sección 6.2 del Manual de Puesta a Producción apuntando al `<NEW_SEASON_ID>` nuevo (reutilizando las `card_definition` habilitadas o aplicando antes las migraciones de nuevas definiciones).
5. **Poblar la agenda de jornadas de la nueva temporada:**
   - Esperar al lunes `06:30 UTC` o disparar el cron `30 6 * * MON` contra producción para cargar las jornadas de LaLiga 27/28.
6. **Verificar en `/library` y `/admin`:**
   - Comprobar que todos los mánagers arrancan con `0/3` cartas en mano, que el mazo tiene el total exacto de copias de la nueva temporada y que las jornadas de calendario corresponden a la nueva campaña.

---

## 6. Playbooks de Incidentes y Recuperación

### Incidente 1 — El reparto automático del lunes (`07:00 UTC`) no se ejecutó
1. Comprobar logs con `wrangler tail --env production` o el panel Cloudflare Dashboard (`Workers & Pages → munchinking-api → Logs / Cron Triggers`).
2. Confirmar en `/admin → Reparto semanal` que la semana actual figura como **Pendiente** (si hubo error SQL, `db.batch` garantizó rollback total sin entregas parciales).
3. Pulsar **Repartir cartas** manualmente en `/admin → Reparto semanal` para resolver la semana al instante.
4. Investigar la causa raíz (límite de subrequests/CPU, temporada sin `is_active = 1`, o falta de copias en `DECK`) antes del lunes siguiente.

### Incidente 2 — La sincronización del calendario Biwenger (`06:30 UTC`) falla
- **Causa habitual A — Cambio en el formato de la API pública no oficial de Biwenger (`cf.biwenger.com/api/v2`):** Zod rechaza la respuesta sin modificar D1.
  - *Mitigación inmediata:* editar las jornadas necesarias a mano en `/admin → Calendario`.
  - *Solución definitiva:* inspeccionar la respuesta JSON actual de `https://cf.biwenger.com/api/v2/competitions/la-liga/data` y `/rounds/la-liga/{id}`, adaptar los esquemas y parsers en `apps/api/src/services/official-calendar-sync.ts`, actualizar `tests/official-calendar-sync.test.ts` y desplegar.
- **Causa habitual B — Límite de 50 subrequests o 10 ms CPU del plan Free:** la sincronización realiza 1 + 38 = 39 peticiones HTTP + 3 D1 (~42 subrequests, muy cerca del techo de 50; CPU medido en 52 ms que hoy pasa por tolerancia pero sin SLA en plan Free).
  - *Solución estructural si empieza a cortarse:* reducir subrequests consultando únicamente las jornadas futuras/activas aún no marcadas como `actual` (o consultar solo las próximas 8–10 jornadas en ventana deslizante), o pasar la cuenta a Workers Paid ($5/mes).
- **Causa habitual C — Nombre de temporada no coincide:** verificar que `season.name` de la temporada activa contiene los dos años (`2026/2027`) concordantes con la temporada que sirve Biwenger.

### Incidente 3 — Un mánager jugó una carta por error o fuera de consenso de la liga
1. Ir a `/admin → Auditoría`.
2. Localizar el movimiento `PLAYED` y pulsar **Devolver carta** (añadiendo motivo opcional).
3. El backend en una sola transacción: mueve `DECK → HAND` del mánager original, registra `RETURNED` ligado al `PLAYED`, envía notificación `CARD_RETURNED`, y **automáticamente desactiva** tanto obligaciones Mus como protecciones locales (`Blindaje`, `Super-Capitán`, `Congelada`, `Blindaje de Clausulazos`) nacidas de esa jugada.
4. *Excepción:* si el mánager ya tiene `3/3` cartas en mano al intentar devolverla, el sistema rechazará la devolución para respetar `MAX_HAND_SIZE = 3`; el mánager debe jugar o descartar primero una carta.

### Incidente 4 — Fallo grave tras un despliegue en Producción
1. **Frontend roto:** en Cloudflare Dashboard (`Pages → munchinking-league → Deployments`) pulsar **Rollback to this deployment** sobre el despliegue previo de `main` (efecto inmediato).
2. **Backend Worker roto:**
   ```powershell
   $env:NODE_USE_SYSTEM_CA = '1'
   corepack pnpm exec wrangler deployments list --env production
   corepack pnpm exec wrangler rollback <VERSION_ID_PREVIO> --env production
   ```
3. **Corrupción o borrado accidental en D1:**
   ```powershell
   $env:NODE_USE_SYSTEM_CA = '1'
   # Consultar bookmark de Time Travel anterior al incidente:
   corepack pnpm exec wrangler d1 time-travel info munchinking-db --timestamp="2026-12-03T10:00:00Z"
   # Restaurar al bookmark verificado (detener operaciones de escritura antes):
   corepack pnpm exec wrangler d1 time-travel restore munchinking-db --bookmark="<BOOKMARK_ID>"
   ```

### Incidente 5 — Mantenimiento de dependencias y cuotas Cloudflare
- **Actualizar dependencias (`pnpm`):** actualizar siempre en una rama desde `develop`, regenerar `pnpm-lock.yaml`, pasar `lint`, `typecheck`, `vitest --maxWorkers=1` y `build`, y probar en Staging antes de `main`. Prestar especial atención a `wrangler`, `@cloudflare/vitest-pool-workers`, `drizzle-orm`, `@trpc/*` y `react`/`vite`.
- **Rotación de tokens:** renovar el `CLOUDFLARE_API_TOKEN` de GitHub Actions al menos anualmente (o de inmediato ante sospecha de exposición) y actualizar el secreto en `Settings → Secrets and variables → Actions`.
- **Vigilancia de límites Free Tier:**
  - Workers Cron Triggers: **4/5 usados** (2 staging + 2 prod). No añadir un 3.º cron en ambos entornos sin consolidar horarios en uno solo o retirar los crons de staging.
  - D1 tamaño/lecturas: con 1 liga de ~10–20 mánagers y ~71 copias por temporada, el consumo anual es inferior al 1 % del límite Free (5 GB almacenamiento, 5M filas leídas/día).
  - Cloudflare Pages: 500 despliegues/mes y ancho de banda ilimitado en plan Free.

---

## 7. Checklist Rápido de Mantenimiento Seguro

Antes de cerrar cualquier tarea de mantenimiento sobre la aplicación final:

- [ ] Cambio desarrollado sobre rama desde `develop` (nunca commits directos a `main`).
- [ ] Fuente de verdad respetada (`season-cards.ts` para cartas, `db/migrations/` aditivas para D1, `packages/domain` sin dependencias de infraestructura).
- [ ] `corepack pnpm lint`, `corepack pnpm typecheck`, `corepack pnpm exec vitest run --maxWorkers=1` y `corepack pnpm build` en verde.
- [ ] Si se tocó arte: `verify_card_art.py` y tests Python de `scripts/` en verde.
- [ ] Verificado en Staging (`https://develop.munchinking-league.pages.dev`) antes de promocionar a `main`.
- [ ] Backup de `munchinking-db` tomado si hay migraciones o scripts SQL sobre Producción.
- [ ] Orden respetado: `D1 migrations` → `Worker API` → `Pages Web`.
- [ ] Documentación actualizada (`docs/06-api-contract.md`, `docs/README.md`, bitácora del cambio).
- [ ] Post-verificación en vivo (`/trpc/health.ping` 200, `/trpc/auth.me` 401 sin sesión, comprobación visual de la pantalla afectada).

# Manual de Mantenimiento — Estado Actual (Staging / `develop`)

| Campo                | Valor                                                                  |
| -------------------- | ---------------------------------------------------------------------- |
| Proyecto             | Munchinking League                                                     |
| Documento            | Manual de Mantenimiento de la Aplicación Actual (hasta la fecha)       |
| Archivo              | `docs/12-manual-mantenimiento-actual.md`                               |
| Versión              | 1.0                                                                    |
| Estado               | VIGENTE PARA EL ENTORNO ACTUAL (PRE-PRODUCCIÓN)                        |
| Fecha de elaboración | 03/12/2026                                                             |
| Entorno cubierto     | Local + Staging (`develop`, `munchinking-api-staging`, `munchinking-db-staging`, Pages Preview) |

---

## 1. Alcance y Mapa Real del Proyecto Actual

Este manual explica cómo **entender, ejecutar, modificar, probar y desplegar cualquier cambio** en la aplicación **tal como existe hoy** (entorno local + staging en Cloudflare, sin producción activa, sin R2, sin `deploy.yml` automático, desplegando manualmente desde Windows sobre la rama `develop`).

### 1.1 Mapa de arquitectura y ficheros clave

```text
munchinking-league/
├── apps/
│   ├── api/                           # Backend Cloudflare Worker (tRPC + Cron Triggers)
│   │   └── src/
│   │       ├── index.ts               # Entrada fetch (/health, /trpc) y scheduled (2 crons)
│   │       ├── context.ts             # Sesión por cookie, DB, timezone, origin
│   │       ├── trpc.ts                # publicProcedure, protectedProcedure, adminProcedure
│   │       ├── security/
│   │       │   ├── password.ts        # PBKDF2-SHA256 (100k iter) + verifyPassword
│   │       │   └── session.ts         # Token opaco 32B, SHA-256 en D1, cookie 14 días
│   │       ├── routers/
│   │       │   ├── index.ts           # appRouter (10 routers)
│   │       │   ├── health.ts          # health.ping
│   │       │   ├── auth.ts            # login, logout, me, changePassword
│   │       │   ├── manager.ts         # getProfile, getHand, listTargets
│   │       │   ├── cards.ts           # mirrorTargets, play, discard
│   │       │   ├── calendar.ts        # list, save (admin)
│   │       │   ├── history.ts         # public, mine
│   │       │   ├── library.ts         # list
│   │       │   ├── notifications.ts   # list, unreadCount, markAsRead, markAllAsRead
│   │       │   ├── distribution.ts    # status, execute (admin)
│   │       │   └── admin.ts           # roster, createUser, dealOptions, dealCard, history, returnCard, sendNotice
│   │       └── services/
│   │           ├── data.ts            # Helpers D1, sesiones, movimientos y DTOs
│   │           ├── distribution.ts    # Reparto semanal idempotente (MANUAL y CRON)
│   │           ├── targeted-deal.ts   # Entrega dirigida de una carta (idempotente)
│   │           ├── official-play.ts   # Resolución servidor de cartas oficiales T26/27
│   │           ├── mus.ts             # Predicados y persistencia de obligación Mus
│   │           ├── card-protections.ts# Guard SQL de escudos (Blindaje, Super-Capitán, Congelada, Clausulazos)
│   │           ├── season-calendar.ts # Evaluación de ventanas horarias de jornadas
│   │           ├── official-calendar-sync.ts # Sincronización semanal con API Biwenger
│   │           └── madrid-calendar-time.ts   # Conversión civil Europe/Madrid ↔ UTC ISO
│   └── web/                           # Frontend React 19 + Vite 6 + Tailwind 4 + TanStack + tRPC
│       ├── functions/trpc/[[path]].ts # Pages Function proxy (mismo origen → Service Binding API)
│       ├── public/
│       │   ├── _routes.json           # Enruta /trpc y /trpc/* a Pages Function
│       │   ├── manifest.webmanifest   # Configuración PWA
│       │   └── icons/                 # Iconos PNG (32, 192, 512, maskable)
│       ├── wrangler.toml              # Binding API de preview → munchinking-api-staging
│       └── src/
│           ├── app/App.tsx            # Rutas (/, /login, /home, /history, /library, /profile, /notifications, /admin)
│           ├── lib/trpc.ts            # Cliente tRPC (/trpc, credentials: include)
│           ├── lib/card-art.ts        # Carga eager de docs/muestras-cartas/cartas/*.webp
│           └── features/
│               ├── auth/              # Login
│               ├── table/             # LeagueLayout, Home, RecentPlays, shared.tsx
│               ├── hand/              # CardFan, CardArtwork, CardFocusSheet, OfficialPlayForm, RollReveal
│               ├── history/           # History (Público / Mis movimientos)
│               ├── library/           # Library (buscador + filtros + detalle)
│               ├── notifications/     # Notifications (descubrimiento + leídas)
│               ├── profile/           # Profile + cambio de contraseña
│               └── admin/             # Admin (lazy-loaded), WeeklyDistribution, TargetedDeal, Audit, SendNotice, CreateUser, OfficialCalendar
├── packages/
│   ├── shared/src/
│   │   ├── constants.ts               # MAX_HAND_SIZE=3, RARITIES, MOVEMENT_TYPES, etc.
│   │   ├── schemas.ts                 # Esquemas Zod compartidos cliente/servidor
│   │   ├── season-cards.ts            # FUENTE ÚNICA DE VERDAD de las 33 cartas T26/27
│   │   ├── types.ts                   # Tipos compartidos
│   │   └── week-key.ts                # Cálculo semana ISO Europe/Madrid (YYYY-Www)
│   └── domain/src/
│       ├── card-lifecycle.ts          # Transiciones DECK ↔ HAND, jugadas, descartes, devoluciones
│       ├── distribution.ts            # Lógica pura de reparto semanal y Fisher-Yates
│       ├── season-play.ts             # Resolvers oficiales, tiradas de dados, validaciones
│       ├── whatsapp-template.ts       # Formateo de mensajes de WhatsApp
│       └── entities.ts / errors.ts    # Entidades y errores de dominio
├── db/
│   ├── schema/index.ts                # Esquema Drizzle completo (12 tablas)
│   ├── migrations/                    # 0000..0006 (SQL versionado)
│   └── seed/                          # cards.seed.ts, catalog.sql.ts, dev.seed.ts, upgrade-catalog.ts
├── docs/muestras-cartas/
│   ├── tintas/                        # SVGs de tinta (13 propios + _por-defecto.svg)
│   ├── cartas/                        # 33 WebP 608×874 empaquetados por Vite en apps/web
│   └── index.html / lamina*.jpg       # Galería y láminas de revisión local
├── scripts/                           # Pipeline Python de arte y marca (extract, generate, verify)
├── tests/                             # 21 suites Vitest (dominio + Worker/D1 reales con Miniflare)
├── wrangler.toml                      # Configuración Cloudflare Worker + D1 + Crons
└── .github/workflows/ci.yml           # CI: lint, typecheck, test, build
```

### 1.2 Recursos reales de Staging (referencia rápida)

- **Cuenta Cloudflare:** `a52f8faa52b90e8b6ae1c7f856388cbf` (plan Workers Free).
- **Web Staging (Preview):** `https://develop.munchinking-league.pages.dev`
- **API Staging (directo):** `https://munchinking-api-staging.munchinking-league-smdp.workers.dev`
- **API Staging (vía mismo origen):** `https://develop.munchinking-league.pages.dev/trpc/health.ping`
- **Base D1 Staging:** `munchinking-db-staging` (`eef4f9a3-e406-4dd1-8b93-54abe2882dff`)
- **Crons activos en staging:** `30 6 * * MON` (calendario Biwenger) y `0 7 * * MON` (reparto semanal).
- **Rama activa:** `develop`.

---

## 2. Desarrollo Local, Pruebas y Validación

### 2.1 Comandos cotidianos desde la raíz del repo

```powershell
Set-Location "c:\Users\palonspo\OneDrive - NTT DATA EMEAL\Documentos\Personal\Liga\munchinking-league"

# Instalar dependencias (solo si cambia package.json o pnpm-lock.yaml)
corepack pnpm install

# Inicializar o resetear D1 local con migraciones + seed dev
corepack pnpm db:migrate:local
corepack pnpm db:seed:local

# Arrancar API local (puerto 8787) y Web local (puerto 5173 con proxy /trpc → 8787)
# Terminal 1:
corepack pnpm dev:api
# Terminal 2:
corepack pnpm dev:web
```

Credenciales locales de prueba (`db/seed/dev.seed.ts`): contraseña `munchinking-dev-2026` para las cuentas de prueba locales (`comisionado` ADMIN, `marco`, `elena`, `diego` MANAGER).

### 2.2 Puerta de calidad obligatoria antes de cualquier commit o despliegue

```powershell
corepack pnpm lint
corepack pnpm typecheck
corepack pnpm exec vitest run --maxWorkers=1
corepack pnpm build
```

> **Particularidad conocida en Windows:** ejecutar Vitest con `--maxWorkers=1`. Sin este parámetro, Miniflare/esbuild puede agotar el timeout de 30 s en `beforeAll` al levantar 11 Workers en paralelo en Windows. En Linux/CI `corepack pnpm test` pasa sin problema.

### 2.3 Probar los Cron Triggers en local

```powershell
# Arrancar API local con soporte de cron manual:
corepack pnpm exec wrangler dev --test-scheduled

# En otra terminal — probar calendario oficial:
curl.exe -sS "http://127.0.0.1:8787/__scheduled?cron=30+6+*+*+MON"

# Probar reparto semanal:
curl.exe -sS "http://127.0.0.1:8787/__scheduled?cron=0+7+*+*+MON"
```

---

## 3. Recetas Paso a Paso para Cualquier Modificación

Cada receta enumera **todos los ficheros que hay que tocar** y **cómo verificar el cambio** para no dejar piezas desincronizadas.

### 3.1 Modificar textos, reglas, rareza o copias de una carta existente

1. **Fuente única del catálogo:** editar la entrada correspondiente en `packages/shared/src/season-cards.ts` (`name`, `nickname`, `description`, `usageRules`, `rarity`, `copies`, `fields`, `targetType`, `page`).
   - El frontend (`CardFan`, `CardFocusSheet`, `Library`, `OfficialPlayForm`) y `db/seed/cards.seed.ts` consumen automáticamente `SEASON_CARDS`.
2. **Si cambió `description`, `usageRules`, `name`, `nickname` o `rarity` en D1:**
   - Crear una nueva migración SQL `db/migrations/000N_descripcion.sql` que actualice `card_definition` (y `card_copy` si cambió `default_copies`, como ejemplo ver `db/migrations/0006_rename_esclavitud.sql`).
   - **Nunca editar una migración ya aplicada (`0000`–`0006`).**
3. **Si cambió `name`, `description` o `rarity` visualmente en la cara de la carta:**
   - Regenerar los `.webp` de `docs/muestras-cartas/cartas/` (ver receta 3.8).
4. **Si cambió una regla mecánica (tiradas, opciones, ventana o escudo):**
   - Revisar `packages/domain/src/season-play.ts` (resolución de efecto y tiradas).
   - Revisar `apps/api/src/services/season-calendar.ts` (ventanas horarias).
   - Revisar `apps/api/src/services/card-protections.ts` (interacción con escudos).
5. **Validar:** actualizar o añadir test en `tests/` (`season-play.test.ts`, `season-calendar.test.ts`, `card-protections.test.ts`) y pasar los 4 comandos de la sección 2.2.

### 3.2 Añadir una carta nueva o renombrar un slug

1. Añadir la definición en `packages/shared/src/season-cards.ts` (con slug único en minúsculas/guiones ASCII, sin guion bajo inicial).
2. Si tiene lógica especial o campos nuevos, añadir el resolver en `packages/domain/src/season-play.ts`, validar su ventana en `apps/api/src/services/season-calendar.ts` y su interacción con protecciones en `apps/api/src/services/card-protections.ts`.
3. Añadir la tinta `docs/muestras-cartas/tintas/<slug>.svg` (o dejar que use `_por-defecto.svg`) y regenerar las imágenes con `generate_card_samples.py` + `verify_card_art.py`.
4. Crear migración SQL `db/migrations/000N_add_card_<slug>.sql` que inserte la `card_definition` y sus `N` filas `card_copy` en `DECK` para la temporada activa (usar `db/migrations/0006_rename_esclavitud.sql` como referencia si es un renombre de slug para mantener la integridad de `card_copy`, `card_movement`, `card_play_effect` y `notification`).
5. Si cambia el total de cartas o copias del catálogo oficial (actualmente 33 cartas / 71 copias), actualizar las aserciones de conteo en `tests/`.

### 3.3 Cambiar una regla de negocio (límite de mano, Mus, protecciones, reparto o mensajes WhatsApp)

| Qué cambiar | Fichero(s) exacto(s) | Tests a revisar |
| --- | --- | --- |
| Límite de mano (actualmente `3`) | `packages/shared/src/constants.ts` (`MAX_HAND_SIZE`) y comprobar queries en `apps/api/src/services/distribution.ts` y `targeted-deal.ts` | `tests/distribution.test.ts`, `tests/targeted-deal-worker.test.ts` |
| Formato de mensajes WhatsApp | `packages/domain/src/whatsapp-template.ts` y `packages/domain/src/season-play.ts` | `tests/domain.test.ts`, `tests/season-play.test.ts` |
| Regla de obligación Mus | `apps/api/src/services/mus.ts`, `apps/api/src/routers/cards.ts`, `apps/api/src/routers/manager.ts` | `tests/mus-worker.test.ts` |
| Reglas de Blindaje / Super-Capitán / Congelada / Clausulazos | `apps/api/src/services/card-protections.ts`, `apps/api/src/services/official-play.ts` | `tests/card-protections.test.ts` |
| Ventanas horarias de jornadas | `apps/api/src/services/season-calendar.ts`, `apps/api/src/services/madrid-calendar-time.ts` | `tests/season-calendar.test.ts`, `tests/madrid-calendar-time.test.ts` |
| Sincronización Biwenger (API, filtros, aplazados) | `apps/api/src/services/official-calendar-sync.ts` y `apps/api/src/index.ts` | `tests/official-calendar-sync.test.ts` |
| Política de contraseñas (actualmente 1..128 chars) | `packages/shared/src/schemas.ts` (`changePasswordInputSchema`, `createUserInputSchema`) y textos en `apps/web/src/features/profile/` y `admin/CreateUser.tsx` | `tests/change-password-worker.test.ts`, `tests/create-user-worker.test.ts` |

### 3.4 Añadir o modificar una tabla o columna en D1 (Base de datos)

1. Actualizar el esquema Drizzle en `db/schema/index.ts` (y relaciones/tipos exportados en `db/index.ts`).
2. Crear manualmente la migración incremental `db/migrations/000N_nombre_descriptivo.sql` (respetando SQLite/D1: claves foráneas, índices, `PRAGMA defer_foreign_keys = ON` solo si se reescriben PKs).
3. Aplicar y probar primero en local:
   ```powershell
   corepack pnpm db:migrate:local
   corepack pnpm exec vitest run --maxWorkers=1
   ```
4. **Antes de aplicar en staging remoto**, exportar respaldo:
   ```powershell
   $env:NODE_USE_SYSTEM_CA = '1'
   corepack pnpm exec wrangler d1 export munchinking-db-staging --remote --env staging --output="$env:TEMP\staging-backup.sql"
   corepack pnpm exec wrangler d1 migrations apply munchinking-db-staging --remote --env staging
   ```

### 3.5 Añadir o modificar un procedimiento de la API (tRPC)

1. Definir los esquemas Zod de entrada (preferiblemente `.strict()`) en `packages/shared/src/schemas.ts` y re-exportarlos en `packages/shared/src/index.ts`.
2. Implementar la lógica de negocio pura en `packages/domain/` (si es regla de dominio) y las consultas/escrituras atómicas (`db.batch`) en `apps/api/src/services/`.
3. Añadir el procedimiento al router correspondiente en `apps/api/src/routers/` eligiendo el middleware correcto:
   - `publicProcedure` (solo `/health` y `auth.login`/`auth.logout`)
   - `protectedProcedure` (requiere cookie de sesión válida)
   - `adminProcedure` (requiere `ctx.user.role === 'ADMIN'`)
4. Si es un router nuevo, registrarlo en `apps/api/src/routers/index.ts`.
5. Actualizar `docs/06-api-contract.md` y añadir tests Worker+D1 reales en `tests/`.

### 3.6 Añadir o modificar una pantalla o componente del Frontend (`apps/web`)

1. Crear o editar el módulo dentro de `apps/web/src/features/<area>/`.
2. Consumir la API exclusivamente a través de `trpcClient` (`apps/web/src/lib/trpc.ts`) + TanStack Query (`useQuery`, `useInfiniteQuery`, `useMutation`), **invalidando las claves de caché** bajo `tableKey(managerId)` al mutar.
3. Si es una ruta nueva, declararla en `apps/web/src/app/App.tsx` (las rutas solo-admin deben ir bajo `lazy()` para mantener el bundle principal por debajo de 500 kB y protegidas por `session.user.role === 'ADMIN'`).
4. Si es visible en la navegación inferior, añadir el enlace en `LeagueLayout` (`apps/web/src/features/table/LeagueLayout` dentro de `apps/web/src/features/table/LeagueTable.tsx`).
5. **Regla de seguridad en cliente:** no almacenar contraseñas en React Query, no aceptar resultados de azar desde el cliente y nunca ocultar errores de conflicto (`CONFLICT`) sin refrescar la mano.

### 3.7 Modificar o añadir ilustraciones de cartas (Pipeline Python de Arte)

> **Entorno Python obligatorio:** usar el intérprete de sistema `C:/Users/palonspo/AppData/Local/Python/pythoncore-3.14-64/python.exe` (tiene `Pillow`, `PyMuPDF`, `numpy`, `opencv-python`). **Nunca** editar SVGs con `Get-Content`/`Set-Content` de PowerShell 5.1 (añade BOM y corrompe UTF-8).

**Flujo para incorporar nuevas ilustraciones desde láminas de referencia:**

1. Colocar la imagen de referencia PNG/JPG en `references/` (o carpeta de entrada) y configurar/ejecutar el extractor:
   ```powershell
   $PY = "C:/Users/palonspo/AppData/Local/Python/pythoncore-3.14-64/python.exe"
   & $PY scripts/extract_reference_inks.py
   ```
   *(También se puede colocar directamente un SVG limpio 400×420 en `docs/muestras-cartas/tintas/<slug>.svg` sin referencias externas).*
2. Regenerar las 33 caras `.webp`, las 4 láminas `.jpg` y la galería `docs/muestras-cartas/index.html`:
   ```powershell
   & $PY scripts/generate_card_samples.py
   ```
3. Verificar integridad y ejecutar tests del pipeline de arte:
   ```powershell
   & $PY scripts/verify_card_art.py
   & $PY -B -m unittest discover -s scripts -p "test_*.py"
   ```
4. Como `apps/web/src/lib/card-art.ts` importa `docs/muestras-cartas/cartas/*.webp` en tiempo de compilación, basta con recompilar y desplegar `apps/web`:
   ```powershell
   corepack pnpm build
   ```

*(Actualmente existen 13 tintas propias y 20 cartas usando `_por-defecto.svg`. Las tintas anteriores archivadas por seguridad se conservan fuera del repo en `Liga/Documentacion/archivo-cartas/`).*

### 3.8 Gestión operativa de usuarios, contraseñas y calendario en Staging

- **Crear un mánager:** entrar en `https://develop.munchinking-league.pages.dev/admin#altas`.
- **Cambiar la propia contraseña:** entrar en `/profile → Cambiar contraseña`.
- **Restablecer la contraseña olvidada de un usuario (no hay reset por email):** generar un nuevo hash `PBKDF2-SHA256` (usando `String.fromCharCode(36)` para evitar que PowerShell expanda `$100000`) y revocar sus sesiones activas en D1:
  ```powershell
  $env:NODE_USE_SYSTEM_CA = '1'
  $HASH = node -e "const c=require('crypto');const s=c.randomBytes(16);const h=c.pbkdf2Sync(process.argv[1],s,100000,32,'sha256').toString('hex');console.log(['pbkdf2_sha256','100000',s.toString('hex'),h].join(String.fromCharCode(36)))" "NuevaClaveTemporal"
  corepack pnpm exec wrangler d1 execute munchinking-db-staging --remote --env staging --command "UPDATE user SET password_hash = '$HASH', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE username = 'usuario'; DELETE FROM session WHERE user_id = (SELECT id FROM user WHERE username = 'usuario');"
  ```
- **Desactivar/reactivar un mánager:**
  ```powershell
  corepack pnpm exec wrangler d1 execute munchinking-db-staging --remote --env staging --command "UPDATE user SET is_active = 0 WHERE username = 'usuario'; UPDATE manager SET is_active = 0 WHERE user_id = (SELECT id FROM user WHERE username = 'usuario'); DELETE FROM session WHERE user_id = (SELECT id FROM user WHERE username = 'usuario');"
  ```
- **Corregir una jornada aplazada o fuera de orden (`outOfOrder`):** entrar en `/admin#calendario`, indicar los minutos civiles en `Europe/Madrid` y marcar `actual` si ya terminó (los registros `actual` nunca son sobreescritos por el cron del lunes).

---

## 4. Despliegue Manual en Staging (Procedimiento Exacto)

Ejecutar **siempre en este orden** desde la raíz del repositorio en PowerShell:

```powershell
Set-Location "c:\Users\palonspo\OneDrive - NTT DATA EMEAL\Documentos\Personal\Liga\munchinking-league"
$env:NODE_USE_SYSTEM_CA = '1'

# 0. Calidad y compilación
corepack pnpm lint
corepack pnpm typecheck
corepack pnpm exec vitest run --maxWorkers=1
corepack pnpm build

# 1. Migraciones D1 (solo si añadiste migraciones nuevas en db/migrations/)
corepack pnpm exec wrangler d1 migrations apply munchinking-db-staging --remote --env staging

# 2. Backend Worker API (si cambió apps/api, packages/* o db/schema)
corepack pnpm exec wrangler deploy --env staging

# 3. Frontend Cloudflare Pages Preview (si cambió apps/web, packages/shared o cartas/*.webp)
Push-Location apps/web
corepack pnpm exec wrangler pages deploy dist --project-name munchinking-league --branch develop
Pop-Location

# 4. Verificación post-despliegue
curl.exe -sS https://develop.munchinking-league.pages.dev/trpc/health.ping
curl.exe -sS https://develop.munchinking-league.pages.dev/ | Select-String "assets/index-"
```

> **Advertencia normal de Wrangler:** mientras `[[r2_buckets]]` siga definido a nivel raíz en `wrangler.toml`, Wrangler imprimirá un aviso sobre `r2_buckets` no heredado en `env.staging`. Es esperado e inocuo.

---

## 5. Solución de Problemas Comunes (Entorno Actual)

| Síntoma | Causa real | Solución |
| --- | --- | --- |
| `UNABLE_TO_GET_ISSUER_CERT_LOCALLY` en Wrangler | Proxy corporativo / almacén CA Windows | Ejecutar `$env:NODE_USE_SYSTEM_CA = '1'` antes de Wrangler (nunca desactivar TLS). |
| `beforeAll` timeout 30 s en `pnpm test` | Paralelismo de Miniflare/esbuild en Windows | Usar `corepack pnpm exec vitest run --maxWorkers=1`. |
| `ModuleNotFoundError: No module named 'PIL'` en scripts de cartas | Se ejecutó Python de otro venv (`CV`) | Usar `C:/Users/palonspo/AppData/Local/Python/pythoncore-3.14-64/python.exe`. |
| SVG corrupto o caracteres rotos tras editar | PowerShell 5.1 `Set-Content` metió BOM/CP1252 | Editar SVGs solo con Python (`encoding='utf-8'`) o herramientas UTF-8 sin BOM. |
| `develop.munchinking-league.pages.dev` sirve el JS antiguo justo tras desplegar | Propagación breve del alias de rama en Pages (15–60 s) | Esperar 30 s y comprobar de nuevo; verificar también la URL directa `<hash>.munchinking-league.pages.dev`. |
| Error `401` inesperado en pruebas manuales | Cookie de sesión expirada (14 días) o sesión revocada tras cambio de clave | Iniciar sesión nuevamente en `/login`. |
| Warning de Vite sobre chunk > 500 kB | Se importó código de Admin o librerías pesadas en el bundle principal | Mantener `/admin` en `lazy(() => ...)` y evitar dependencias pesadas en el árbol inicial. |

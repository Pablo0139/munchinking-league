# Manual de Puesta a Producción — Paso a Paso

| Campo                | Valor                                             |
| -------------------- | ------------------------------------------------- |
| Proyecto             | Munchinking League                                |
| Documento            | Manual de Puesta a Producción (Staging → Go-Live) |
| Archivo              | `docs/11-manual-puesta-a-produccion.md`           |
| Versión              | 1.0                                               |
| Estado               | OPERATIVO                                         |
| Fecha de elaboración | 03/12/2026                                        |
| Rama de partida      | `develop` (`702423b` y siguientes)                |

---

## 1. Propósito y fotografía del punto de partida

Este manual recoge **todo lo necesario, paso a paso y en orden exacto**, para completar **Munchinking League** desde su estado actual (`develop` en staging) hasta la **puesta en producción definitiva** sobre Cloudflare Free Tier (`main`), incluyendo comprobaciones previas, decisiones abiertas, aprovisionamiento, carga inicial, QA en móvil y plan de rollback.

### Estado real verificado al inicio de este manual (03/12/2026)

| Componente | Estado actual | Pendiente para Producción |
| --- | --- | --- |
| Código monorepo (`apps/api`, `apps/web`, `packages/*`, `db/`) | Fases 1–5 + catálogo T26/27 + calendario + sincronización Biwenger + entrega dirigida + alta de usuarios + cambio de contraseña + animación de tiradas + arte de cartas. 295/295 tests en verde. | Ningún bloque funcional MVP obligatorio pendiente salvo los ajustes opcionales de Fase 6 (arte restante, botón manual de sync calendario si se desea, y configuración de producción). |
| Ilustraciones de cartas (`docs/muestras-cartas/cartas/*.webp`) | 33/33 `.webp` generados y empaquetados por Vite (sin dependencia de R2). **13 cartas** con ilustración propia y **20** usando la tinta oficial por defecto (`_por-defecto.svg`). | Opcional: ilustrar las 20 cartas restantes antes o después del Go-Live (el sistema ya es totalmente funcional con las 33 imágenes actuales). |
| Base de datos D1 | `munchinking-db-staging` creada (`eef4f9a3-e406-4dd1-8b93-54abe2882dff`), migraciones `0000`–`0006` aplicadas, 33 definiciones / 71 copias / 36 jornadas cargadas. | Crear `munchinking-db` de producción, sustituir el UUID marcador `00000000-0000-0000-0000-000000000002` en `wrangler.toml`, aplicar migraciones y sembrar liga/temporada/catálogo/admin real. |
| Worker API (`apps/api`) | `munchinking-api-staging` desplegado en Cloudflare (`munchinking-api-staging.munchinking-league-smdp.workers.dev`) con crons `30 6 * * MON` y `0 7 * * MON`. Primer cron semanal `2026-W49` ejecutado el 30/11/2026. | Limpiar bloque R2 no usado de producción en `wrangler.toml`, desplegar `munchinking-api` (`--env production`) y validar ambos crons y `/health`. |
| Frontend Pages (`apps/web`) | Proyecto `munchinking-league` creado sin integración Git. Preview `https://develop.munchinking-league.pages.dev` desplegado con Service Binding `API -> munchinking-api-staging`. Producción sin despliegues. | Añadir Service Binding de producción `API -> munchinking-api` en `apps/web/wrangler.toml`, desplegar rama `main` en Pages (`https://munchinking-league.pages.dev`) y/o conectar GitHub Actions `deploy.yml`. |
| GitHub (`main` vs `develop`) | `develop` acumula todo el desarrollo; `main` sigue en el commit inicial `e2bdea0`. Solo existe `.github/workflows/ci.yml`. | Proteger ramas `main` y `develop`, crear `.github/workflows/deploy.yml` (o desplegar vía Wrangler controlado), abrir PR `develop -> main` y publicar. |
| R2 (almacenamiento de objetos) | No activado en la cuenta Cloudflare por decisión expresa de no asociar tarjeta/suscripción. Las 33 cartas `.webp` (~3,5 MB totales) se sirven como estáticos versionados desde Pages. | **Decisión consolidada:** mantener producción **sin R2** (0 €, sin tarjeta) retirando `[[env.production.r2_buckets]]` de `wrangler.toml`. |
| QA en dispositivos físicos y cuentas reales | Solo probado en local y staging con `pablo` (ADMIN) y `cachuli` (MANAGER). | Prueba piloto en iOS Safari y Android Chrome (PWA + cookies + portapapeles WhatsApp) y alta de los mánagers reales de la liga. |

---

## 2. Prerrequisitos y entorno de trabajo

Antes de empezar cualquiera de los pasos siguientes, verificar en la máquina de despliegue:

1. **Herramientas instaladas:**
   - Node.js `>= 22.0.0` (`node -v`) y Corepack activado (`corepack pnpm -v` → `10.12.1`).
   - Git configurado con credenciales válidas para `https://github.com/Pablo0139/munchinking-league.git` (preferiblemente Git Credential Manager o `gh auth login`, nunca un token en `.git/config`).
   - Python 3.14 de sistema con `Pillow`, `PyMuPDF`, `numpy` y `opencv-python` **solo** si se van a regenerar cartas o tintas (`C:/Users/palonspo/AppData/Local/Python/pythoncore-3.14-64/python.exe`).
2. **Directorio de trabajo y certificados en Windows corporativo:**
   - Abrir PowerShell en la raíz del repositorio (`...\Personal\Liga\munchinking-league`).
   - **Obligatorio en red corporativa Windows** antes de ejecutar Wrangler para evitar `UNABLE_TO_GET_ISSUER_CERT_LOCALLY` sin desactivar TLS:

```powershell
Set-Location "c:\Users\palonspo\OneDrive - NTT DATA EMEAL\Documentos\Personal\Liga\munchinking-league"
$env:NODE_USE_SYSTEM_CA = '1'
```

3. **Autenticación Cloudflare verificada:**

```powershell
corepack pnpm exec wrangler whoami
```

Debe mostrar la cuenta `a52f8faa52b90e8b6ae1c7f856388cbf` con permisos `workers (write)`, `d1 (write)` y `pages (write)`. Si caducó la sesión, ejecutar `corepack pnpm exec wrangler login`.

> **Aviso de cuota Cloudflare Free Tier (crítico):**
> La cuenta está en el plan **Workers Free**, cuyo límite duro es de **5 Cron Triggers por cuenta** (error `10072` si se excede).
> Actualmente `munchinking-api-staging` consume **2 crons** (`30 6 * * MON` y `0 7 * * MON`). Al desplegar producción (`munchinking-api`) se consumirán **otros 2 crons**, quedando en **4 de 5** (1 libre). No crear Workers adicionales con crons sin revisar esta cuota.

---

## 3. Paso 1 — Congelar decisiones previas al lanzamiento

Antes de tocar infraestructura de producción, confirmar estas 5 decisiones operativas:

1. **Arte de las 20 cartas pendientes:**
   - **Opción A (recomendada para salir ya):** salir a producción con las 13 ilustraciones propias + 20 con el emblema oficial en tinta negra (`_por-defecto.svg`) y sustituir ilustraciones progresivamente tras el Go-Live (Vite re-empaqueta los `.webp` con hash automático y no requiere migraciones ni cambios de código).
   - **Opción B:** completar las 20 tintas faltantes antes del lanzamiento siguiendo el bloque «Gestión de arte» del manual de mantenimiento.
2. **Dominio público de producción:**
   - Por defecto: `https://munchinking-league.pages.dev` (ya configurado en `wrangler.toml` como `APP_ORIGIN` de producción, 0 €).
   - Si se compra/asocia un dominio propio (p. ej. `cartas.munchinking.es`), actualizar `APP_ORIGIN` en `[env.production.vars]` y configurar el Custom Domain en Cloudflare Pages.
3. **Estrategia de despliegue:**
   - **Opción A (manual controlada con Wrangler):** igual que staging actual, ejecutando scripts locales verificados.
   - **Opción B (recomendada para producción estable):** activar despliegue automático desde GitHub Actions (`.github/workflows/deploy.yml`) al fusionar en `main` / `develop`.
4. **Temporada inicial de producción:**
   - Nombre exacto en D1: debe contener `2026` y `2027` (por ejemplo, `Temporada 2026/2027`) para que `syncOfficialCalendar` haga coincidir `26/27` con la temporada de Biwenger/LaLiga.
5. **Listado definitivo de mánagers de la liga:**
   - Preparar fuera de Git una lista con: `username` (minúsculas, sin espacios, 2–64 caracteres `[\p{L}\p{N}._-]+`), `displayName`, `teamName` (opcional) y rol (`ADMIN` para el comisionado; `MANAGER` para el resto).

---

## 4. Paso 2 — Cerrar los ajustes técnicos pendientes en el repositorio (`develop`)

Antes de aprovisionar producción, aplicar en la rama `develop` estos ajustes de configuración imprescindibles para que producción funcione sin R2 y con Pages Functions enrutando `/trpc/*` al Worker de producción.

### 4.1 Retirar el binding R2 de producción en `wrangler.toml`

El archivo `wrangler.toml` de la raíz todavía conserva al final:

```toml
[[env.production.r2_buckets]]
binding = "ASSETS_BUCKET"
bucket_name = "munchinking-assets"
```

Como la cuenta Cloudflare no tiene R2 habilitado (error `10042` si se intenta desplegar con ese bloque) y todas las ilustraciones ya se empaquetan en Pages con `apps/web/src/lib/card-art.ts`, **eliminar** ese bloque `[[env.production.r2_buckets]]` antes del primer `wrangler deploy --env production`.

*(Opcional)* También se puede retirar el bloque top-level `[[r2_buckets]]` si no se va a usar ni en local, eliminando así el warning recurrente de Wrangler en cada comando `--env staging` / `--env production`.

### 4.2 Configurar el Service Binding `API` de producción en `apps/web/wrangler.toml`

Actualmente `apps/web/wrangler.toml` solo tiene configurado el entorno `preview`:

```toml
name = "munchinking-league"
pages_build_output_dir = "./dist"
compatibility_date = "2026-04-01"

[[env.preview.services]]
binding = "API"
service = "munchinking-api-staging"
```

Añadir el bloque de producción para que `apps/web/functions/trpc/[[path]].ts` invoque a `munchinking-api` bajo el mismo origen (`https://munchinking-league.pages.dev/trpc/*`), garantizando que las cookies `HttpOnly; Secure; SameSite=Lax` funcionen en iOS Safari sin bloqueos ITP:

```toml
[[env.production.services]]
binding = "API"
service = "munchinking-api"
```

> **Comprobación obligatoria:** nunca apuntar `env.production.services` a `munchinking-api-staging`, ni `env.preview.services` a `munchinking-api`.

### 4.3 Revisar que `apps/api` y `apps/web` de staging estén alineados con el último commit

Antes de promocionar a producción, validar que todo funciona en staging:

```powershell
corepack pnpm lint
corepack pnpm typecheck
corepack pnpm exec vitest run --maxWorkers=1
corepack pnpm build
```

Si se han hecho cambios en `apps/api` o `packages/*`, desplegar también el Worker de staging y la web de staging (ver sección 4 del manual de mantenimiento actual) y verificar `https://develop.munchinking-league.pages.dev/trpc/health.ping`.

### 4.4 (Opcional pero recomendado) Añadir mejoras menores de Fase 6 antes de congelar

Evaluar si se incluyen antes del Go-Live o en v1.1:

- **Botón «Sincronizar calendario ahora» en `/admin`:** actualmente el calendario oficial se sincroniza solo vía cron los lunes a las 06:30 UTC (o ejecutando una prueba de cron). Exponer `calendar.syncNow` en `apps/api/src/routers/calendar.ts` permite al comisionado actualizar horarios tras anuncios de LaLiga sin esperar al lunes.
- **Limpieza de sesiones expiradas/revocadas:** añadir un `DELETE FROM session WHERE expires_at < ? OR revoked_at IS NOT NULL` dentro del cron semanal de mantenimiento para evitar acumulación indefinida en D1.
- **Tests de `vitest` en Windows:** añadir `maxWorkers: 1` o aumentar `hookTimeout` solo si se quiere que `corepack pnpm test` sin flags no expire en equipos lentos con Miniflare (en GitHub Actions Ubuntu corre holgado con los valores por defecto).

---

## 5. Paso 3 — Aprovisionar la infraestructura de Producción en Cloudflare

> **Regla de seguridad:** ejecutar estos pasos **únicamente** cuando se haya decidido lanzar producción. No mezclar nunca `--env staging` con `--env production`.

### 5.1 Crear la base de datos D1 de producción

```powershell
$env:NODE_USE_SYSTEM_CA = '1'
corepack pnpm exec wrangler d1 create munchinking-db --location weur
```

1. Copiar el `database_id` (UUID) que devuelve el comando.
2. Abrir `wrangler.toml` en la raíz del proyecto y reemplazar el valor marcador en `[[env.production.d1_databases]]`:
   - Antes: `database_id = "00000000-0000-0000-0000-000000000002"`
   - Después: `database_id = "<UUID_REAL_DE_MUNCHINKING_DB>"`
3. Verificar con:

```powershell
corepack pnpm exec wrangler d1 list --json
```

Deben aparecer exactamente dos bases: `munchinking-db-staging` y `munchinking-db`.

### 5.2 Aplicar todas las migraciones en `munchinking-db` (producción)

```powershell
corepack pnpm exec wrangler d1 migrations apply munchinking-db --remote --env production
```

Confirmar que no quedan migraciones pendientes y que constan `0000` hasta `0006`:

```powershell
corepack pnpm exec wrangler d1 migrations list munchinking-db --remote --env production
```

### 5.3 Configurar secretos del Worker de producción (si aplica)

Aunque la autenticación actual utiliza tokens aleatorios de 256 bits (`crypto.getRandomValues`) hasheados con `SHA-256` en D1 y `PBKDF2-SHA256` con sal por contraseña, conviene dejar definido `SESSION_SECRET` por higiene operativa y compatibilidad futura con `WorkerEnv`:

```powershell
# Generar un secreto hexadecimal de 64 caracteres (32 bytes) localmente y pegarlo cuando Wrangler lo pida
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
corepack pnpm exec wrangler secret put SESSION_SECRET --env production
```

*(Nunca guardar el secreto en el repositorio, bitácoras ni OneDrive).*

### 5.4 Validar y desplegar el Worker API de producción (`munchinking-api`)

1. Hacer prueba en seco primero y verificar bindings (debe mostrar `munchinking-db`, `APP_TIMEZONE = "Europe/Madrid"`, `APP_ORIGIN = "https://munchinking-league.pages.dev"` y ningún bucket R2):

```powershell
corepack pnpm exec wrangler deploy --dry-run --env production
```

2. Desplegar el Worker de producción:

```powershell
corepack pnpm exec wrangler deploy --env production
```

3. Comprobar que Cloudflare registró los dos crons (`30 6 * * MON` y `0 7 * * MON`) y que el endpoint de salud responde `200 OK`:

```powershell
corepack pnpm exec wrangler deployments list --env production
curl.exe -sS https://munchinking-api.munchinking-league-smdp.workers.dev/health
```

> **Nota sobre propagación de crons:** Cloudflare puede tardar hasta 15 minutos en activar crones recién creados.

---

## 6. Paso 4 — Inicializar los datos reales de Producción en D1

> **ADVERTENCIA CRÍTICA:** **NUNCA** ejecutar `dev.seed.sql` ni `corepack pnpm db:seed:local` contra producción. Ese script contiene contraseñas fijas públicas (`munchinking-dev-2026`) y cuentas de prueba.

El aprovisionamiento de producción se realiza en **cuatro subpasos limpios e idempotentes**:

### 6.1 Crear Liga, Temporada 2026/2027 y primer usuario `ADMIN` (comisionado)

Generar un script SQL temporal **fuera del repositorio** (por ejemplo, en `$env:TEMP\bootstrap-prod.sql`), utilizando UUIDs nuevos (`crypto.randomUUID()`) y un hash `PBKDF2-SHA256` (100.000 iteraciones, sal aleatoria de 16 bytes) con una contraseña fuerte única para el administrador:

```powershell
node --input-type=module -e "
import { randomBytes, randomUUID, pbkdf2Sync } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const adminUsername = 'pablo'; // ajustar si procede
const adminDisplay = 'Pablo';
const adminTeam = 'C.A. P.Simeone';
const rawPassword = randomBytes(18).toString('base64url'); // guardar en gestor de contraseñas y borrar de consola

const salt = randomBytes(16);
const hash = pbkdf2Sync(rawPassword, salt, 100000, 32, 'sha256').toString('hex');
const passwordHash = ['pbkdf2_sha256', '100000', salt.toString('hex'), hash].join(String.fromCharCode(36));

const now = new Date().toISOString();
const leagueId = randomUUID();
const seasonId = randomUUID();
const userId = randomUUID();
const managerId = randomUUID();

const sql = [
  'PRAGMA foreign_keys = ON;',
  \`INSERT INTO league (id, name, created_at) VALUES ('\${leagueId}', 'Munchinking League', '\${now}');\`,
  \`INSERT INTO season (id, league_id, name, is_active, created_at) VALUES ('\${seasonId}', '\${leagueId}', 'Temporada 2026/2027', 1, '\${now}');\`,
  \`INSERT INTO user (id, username, password_hash, role, is_active, created_at, updated_at) VALUES ('\${userId}', '\${adminUsername}', '\${passwordHash}', 'ADMIN', 1, '\${now}', '\${now}');\`,
  \`INSERT INTO manager (id, user_id, league_id, display_name, team_name, avatar_url, is_active, created_at) VALUES ('\${managerId}', '\${userId}', '\${leagueId}', '\${adminDisplay}', '\${adminTeam}', NULL, 1, '\${now}');\`
].join('\n') + '\n';

writeFileSync(process.env.TEMP + '/bootstrap-prod.sql', sql, 'utf8');
console.log('LEAGUE_ID=' + leagueId);
console.log('SEASON_ID=' + seasonId);
console.log('ADMIN_PASSWORD=' + rawPassword);
"
```

1. Guardar la contraseña mostrada en un gestor de contraseñas seguro (nunca en Git ni OneDrive).
2. Ejecutar el SQL contra producción y borrar el archivo temporal inmediatamente:

```powershell
corepack pnpm exec wrangler d1 execute munchinking-db --remote --env production --file="$env:TEMP\bootstrap-prod.sql"
Remove-Item "$env:TEMP\bootstrap-prod.sql" -Force
```

### 6.2 Cargar el catálogo oficial T26/27 (33 cartas, 71 copias) para la temporada de producción

> **Atención importante:** `db/seed/upgrade-catalog.ts` y `db/seed/catalog.sql.ts` utilizan por defecto los UUIDs fijos del entorno dev (`deterministicUuid('league:munchinking')` y `deterministicUuid('season:2026-2027')`). Si en producción generaste UUIDs propios para `league` y `season`, debes pasar esos UUIDs reales al generar el SQL del catálogo (o bien usar los UUIDs deterministas de liga/temporada).

Para cargar las 33 cartas y 71 copias vinculadas a la `SEASON_ID` real de producción:

```powershell
node --experimental-strip-types --input-type=module -e "
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { INITIAL_CARD_CATALOG_SEED } from './db/seed/cards.seed.ts';

const leagueId = '<LEAGUE_ID_PRODUCCION>';
const seasonId = '<SEASON_ID_PRODUCCION>';
const created = new Date().toISOString();
const uuid = (k) => {
  const h = createHash('sha256').update('munchinking:' + k).digest('hex');
  return [h.slice(0,8), h.slice(8,12), '4'+h.slice(13,16), '8'+h.slice(17,20), h.slice(20,32)].join('-');
};
const q = (v) => \"'\" + String(v).replace(/'/g, \"''\") + \"'\";

const stmts = ['PRAGMA foreign_keys = ON;'];
for (const c of INITIAL_CARD_CATALOG_SEED) {
  const defId = uuid('card_definition:' + c.slug);
  stmts.push(\`INSERT INTO card_definition (id, slug, name, nickname, description, usage_rules, rarity, target_type, default_copies, image_url, whatsapp_template, is_enabled, created_at) VALUES (\${q(defId)}, \${q(c.slug)}, \${q(c.name)}, \${q(c.nickname)}, \${q(c.description)}, \${q(c.usageRules)}, \${q(c.rarity)}, \${q(c.targetType)}, \${c.defaultCopies}, \${q(c.imageUrl)}, \${q(c.whatsappTemplate)}, 1, \${q(created)}) ON CONFLICT(id) DO NOTHING;\`);
  for (let n = 1; n <= c.defaultCopies; n++) {
    const copyId = uuid(\`card_copy:\${seasonId}:\${c.slug}:\${n}\`);
    stmts.push(\`INSERT INTO card_copy (id, season_id, card_definition_id, current_manager_id, location, created_at) VALUES (\${q(copyId)}, \${q(seasonId)}, \${q(defId)}, NULL, 'DECK', \${q(created)}) ON CONFLICT(id) DO NOTHING;\`);
  }
}
writeFileSync(process.env.TEMP + '/catalog-prod.sql', stmts.join('\n') + '\n', 'utf8');
console.log('Generated ' + stmts.length + ' SQL statements.');
"
corepack pnpm exec wrangler d1 execute munchinking-db --remote --env production --file="$env:TEMP\catalog-prod.sql"
Remove-Item "$env:TEMP\catalog-prod.sql" -Force
```

Verificar conteos en producción:

```powershell
corepack pnpm exec wrangler d1 execute munchinking-db --remote --env production --command "SELECT count(*) AS defs FROM card_definition WHERE is_enabled=1; SELECT count(*) AS copies FROM card_copy WHERE location='DECK';"
```

Resultado esperado: `defs = 33`, `copies = 71`.

### 6.3 Poblar el calendario oficial de LaLiga en producción sin esperar al lunes

Para no arrancar producción con la agenda vacía antes del primer lunes a las 06:30 UTC, disparar únicamente el cron de calendario contra producción mediante `wrangler dev --remote --test-scheduled`:

```powershell
# Terminal 1 (desde la raíz del repo):
$env:NODE_USE_SYSTEM_CA = '1'
corepack pnpm exec wrangler dev --remote --env production --test-scheduled --port 8789

# Terminal 2 (disparar SOLO el cron del calendario, NUNCA el 0 7 * * MON):
curl.exe -sS "http://127.0.0.1:8789/__scheduled?cron=30+6+*+*+MON"
```

Detener el servidor de Terminal 1 tras confirmar el log `[scheduled] Official calendar reviewed.` y validar en D1:

```powershell
corepack pnpm exec wrangler d1 execute munchinking-db --remote --env production --command "SELECT count(*) AS rounds FROM season_round_calendar;"
```

*(Deben figurar ~36 jornadas cargadas. Si alguna jornada quedó en `outOfOrder` como J6 o J23, cargarla a mano desde `/admin → Calendario` si se va a jugar una carta en esa jornada).*

### 6.4 Dar de alta a los mánagers reales de la liga

Una vez desplegado el frontend de producción (Paso 5), entrar como `ADMIN` en `https://munchinking-league.pages.dev/admin#altas` y dar de alta cada cuenta con su `username`, `displayName` y contraseña inicial individual.

*(Opcional)* Si se quiere rellenar también el campo `team_name` (que el formulario de alta deja en `NULL`), actualizarlo con `wrangler d1 execute`:

```powershell
corepack pnpm exec wrangler d1 execute munchinking-db --remote --env production --command "UPDATE manager SET team_name = 'Nombre del Equipo' WHERE user_id = (SELECT id FROM user WHERE username = 'usuario');"
```

---

## 7. Paso 5 — Desplegar el Frontend de Producción en Cloudflare Pages

### 7.1 Compilar y desplegar `apps/web` en la rama `main` de Pages

1. Asegurarse de que `apps/web/wrangler.toml` ya incluye `[[env.production.services]]` apuntando a `munchinking-api`.
2. Compilar el monorepo desde la raíz:

```powershell
corepack pnpm build
```

3. Desplegar el artefacto a la rama de producción (`main`) del proyecto Pages `munchinking-league`:

```powershell
Push-Location apps/web
$env:NODE_USE_SYSTEM_CA = '1'
corepack pnpm exec wrangler pages deploy dist --project-name munchinking-league --branch main
Pop-Location
```

### 7.2 Verificar el enlace de extremo a extremo en Producción

```powershell
curl.exe -sS https://munchinking-league.pages.dev/trpc/health.ping
curl.exe -sI https://munchinking-league.pages.dev/
curl.exe -sI https://munchinking-league.pages.dev/manifest.webmanifest
```

Resultados esperados:
- `/trpc/health.ping` → HTTP `200`, `{"result":{"data":{"status":"ok","service":"munchinking-api","currentWeekKey":"2026-W..."}}}`.
- `/` → HTTP `200`, HTML con el último hash `assets/index-*.js`.
- `/manifest.webmanifest` → HTTP `200`.
- Verificar que un procedimiento protegido sin cookie devuelve `401 UNAUTHORIZED`:

```powershell
curl.exe -i -sS https://munchinking-league.pages.dev/trpc/auth.me
```

---

## 8. Paso 6 — Promoción Git (`develop` → `main`), CI/CD y Protección de Ramas

### 8.1 Sincronizar `main` con `develop`

Actualmente `main` está en `e2bdea0` y `develop` contiene todo el proyecto. Para promocionar limpiamente:

1. Verificar que `develop` tiene árbol limpio y CI en verde en GitHub.
2. En GitHub, abrir Pull Request **`develop` → `main`** (con merge commit, sin squash si se desea conservar la trazabilidad de fases).
3. Esperar a que pase el workflow `.github/workflows/ci.yml` (`Lint, Typecheck, Test & Build`).
4. Fusionar el PR en `main` y crear una etiqueta de versión:

```powershell
git checkout main
git pull origin main
git tag -a v1.0.0 -m "Release v1.0.0 - Munchinking League T26/27"
git push origin v1.0.0
```

### 8.2 Activar Branch Protection en GitHub (`Settings → Branches`)

Configurar reglas para **`main`** (y opcionalmente **`develop`**):
- Require a pull request before merging.
- Require status checks to pass before merging → marcar `Lint, Typecheck, Test & Build`.
- Do not allow bypassing / force pushes / branch deletions.

### 8.3 (Recomendado) Automatizar despliegues con `.github/workflows/deploy.yml`

Para dejar de desplegar manualmente desde el portátil:

1. Crear un **API Token** en Cloudflare (`My Profile → API Tokens → Create Custom Token`) con permisos mínimos sobre la cuenta `a52f8faa52b90e8b6ae1c7f856388cbf`:
   - `Account · D1 · Edit`
   - `Account · Workers Scripts · Edit`
   - `Account · Cloudflare Pages · Edit`
2. Guardar dos secretos en GitHub (`Repository Settings → Secrets and variables → Actions`):
   - `CLOUDFLARE_API_TOKEN`: el token recién creado.
   - `CLOUDFLARE_ACCOUNT_ID`: `a52f8faa52b90e8b6ae1c7f856388cbf`.
3. Añadir `.github/workflows/deploy.yml` con flujo:
   - En `push` a `develop` → `wrangler d1 migrations apply munchinking-db-staging --remote --env staging` → `wrangler deploy --env staging` → `pnpm build` → `wrangler pages deploy apps/web/dist --project-name munchinking-league --branch develop`.
   - En `push` a `main` → mismo orden sobre `--env production` y `--branch main`.

> **Orden obligatorio en cualquier despliegue:** siempre **1) Migraciones D1 → 2) Worker API → 3) Pages Web**. Así ninguna petición del nuevo frontend golpea una API o un esquema antiguos.

---

## 9. Paso 7 — Checklist de QA en Dispositivos Físicos (Go / No-Go)

Ejecutar esta batería completa antes de repartir credenciales a toda la liga. Probar al menos en **un iPhone (Safari iOS)** y **un Android (Chrome)** sobre la URL real (`https://munchinking-league.pages.dev`):

| # | Prueba | Resultado esperado | Criterio |
| --- | --- | --- | --- |
| 1 | Acceso sin sesión a `/home` y `/admin` | Redirige automáticamente a `/login`. | Bloqueante |
| 2 | Inicio de sesión como `ADMIN` en iOS Safari y Android Chrome | Cookie `HttpOnly; Secure; SameSite=Lax` persistida tras recargar la pestaña y tras cerrar/reabrir la PWA. | Bloqueante |
| 3 | Instalación PWA («Añadir a pantalla de inicio») | Icono morado oficial (`league-192`/`league-512`/`league-maskable`), abre en modo `standalone` sin barra de URL. | Bloqueante |
| 4 | Biblioteca (`/library`) | Muestra exactamente **33 cartas**, suma **71 copias** (3×11 comunes, 2×16 raras, 1×6 épicas), buscador y filtros de rareza funcionan y las 33 imágenes `.webp` cargan sin errores 404. | Bloqueante |
| 5 | Cambio de contraseña (`/profile`) | Cambiar contraseña de una cuenta de prueba cierra sesión y obliga a entrar con la nueva. | Bloqueante |
| 6 | Alta de mánager (`/admin#altas`) | Crea cuenta `MANAGER` y permite iniciar sesión inmediatamente. | Bloqueante |
| 7 | Entrega dirigida y notificación (`/admin#entrega` + `/notifications`) | El destinatario ve badge `1`, abre la notificación con animación de descubrimiento y la carta aparece en su mano (`1/3`), boca abajo por defecto. | Bloqueante |
| 8 | Jugada con tirada y copiado a WhatsApp (`/home`) | Jugar una carta con tirada (o probar en staging) muestra la animación de dados, genera el texto oficial y el botón **Copiar mensaje para WhatsApp** copia correctamente al portapapeles de iOS/Android. | Bloqueante |
| 9 | Devolución administrativa (`/admin#auditoria`) | Al devolver una carta `PLAYED`, vuelve a la mano del mánager y le llega notificación `CARD_RETURNED`. | Bloqueante |
| 10 | Calendario oficial (`/admin#calendario`) | Se listan las jornadas de LaLiga T26/27 sincronizadas en hora de `Europe/Madrid`. | Bloqueante |
| 11 | Comprobación de límites de red/CPU del cron | En `wrangler tail --env production` el primer lunes tras Go-Live, ambos crons (`06:30 UTC` y `07:00 UTC`) finalizan con `outcome: ok`. | Seguimiento |

> **Higiene tras QA:** si creaste una cuenta temporal de pruebas en producción, no ejecutes jugadas reales con ella (o haz el QA destructivo en **staging** y en producción verifica solo login, biblioteca, calendario y entrega/devolución controlada antes de limpiar o mantener limpio el historial).

---

## 10. Paso 8 — Go-Live y Comunicación a los Mánagers

1. **Entrega de credenciales:** enviar a cada mánager por mensaje privado (nunca por el grupo general de WhatsApp):
   - URL oficial: `https://munchinking-league.pages.dev`
   - Su `username` y contraseña inicial temporal.
   - Instrucción de entrar en **Perfil → Cambiar contraseña** tras el primer acceso e instalar la app en la pantalla de inicio del móvil.
2. **Primer reparto oficial:**
   - **Automático:** esperar al lunes a las 07:00 UTC (08:00 CET / 09:00 CEST), cuando se ejecuta el cron `0 7 * * MON`.
   - **O manual de arranque:** si se desea inaugurar la temporada en otro día, usar `/admin → Reparto semanal → Repartir cartas` una vez dados de alta todos los mánagers activos.
3. **Verificación del primer lunes automático:**
   - El lunes siguiente al lanzamiento, entrar en `/admin → Reparto semanal` después de las 07:05 UTC y confirmar `Origen: Automático (CRON)` y el conteo correcto de cartas repartidas y excluidos por mano llena.
   - Revisar en `/admin → Calendario` que las jornadas sigan actualizadas.
4. **Higiene de sesión OAuth local:**
   - Si no se van a hacer más operaciones manuales con Wrangler desde el portátil y se activó CI/CD, revocar la sesión local con `corepack pnpm exec wrangler logout`.

---

## 11. Plan de Contingencia y Rollback en Producción

Si se detecta un fallo grave tras publicar en producción:

1. **Rollback rápido del Frontend (Pages):**
   - Desde Cloudflare Dashboard (`Workers & Pages → munchinking-league → Deployments`) o mediante CLI, promocionar el deployment anterior de `main` a producción (instantáneo, sin rebuild).
2. **Rollback rápido del Backend (Worker API):**
   ```powershell
   $env:NODE_USE_SYSTEM_CA = '1'
   corepack pnpm exec wrangler deployments list --env production
   corepack pnpm exec wrangler rollback <VERSION_ID_ANTERIOR> --env production
   ```
3. **Resguardo y restauración de D1 (Base de datos):**
   - Antes de aplicar cualquier migración futura en producción, exportar siempre una copia de seguridad local fuera de Git:
   ```powershell
   $env:NODE_USE_SYSTEM_CA = '1'
   corepack pnpm exec wrangler d1 export munchinking-db --remote --env production --output="$env:TEMP\munchinking-prod-backup-$(Get-Date -Format 'yyyyMMdd-HHmm').sql"
   ```
   - Cloudflare D1 además ofrece **Time Travel** (`wrangler d1 time-travel info/restore munchinking-db`) para restaurar a cualquier punto de los últimos 7 días (Free) / 30 días (Paid) en caso de corrupción o error humano irreversible.
4. **Fallo del cron semanal del lunes:**
   - Si el cron del calendario (`06:30 UTC`) falla por cambio de API en Biwenger o por límite de CPU/subrequests: las jornadas ya guardadas se conservan intactas y el comisionado puede editar la jornada en curso desde `/admin#calendario`.
   - Si el cron de reparto (`07:00 UTC`) falla: no deja lotes a medias (transacción atómica en `db.batch`); el comisionado puede ejecutar el reparto manualmente desde `/admin#reparto` ese mismo lunes sin riesgo de duplicidad.

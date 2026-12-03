# 🃏 Munchinking League

> Aplicación web complementaria (Mobile First & PWA) para la gestión oficial de Cartas Personalizadas de la **Munchinking League**.

---

## Visión general

**Munchinking League** complementa la competición deportiva gestionada en Biwenger actuando como el **registro oficial e inmutable de cartas** de la temporada:

- **Mano privada en abanico** (máximo 3 cartas por manager, ocultas por defecto).
- **Juego y descarte instantáneo** con retorno automático de la copia al mazo (`Deck`).
- **Generación oficial de mensajes para WhatsApp** listos para copiar y pegar en el grupo de la liga.
- **Reparto semanal automático** cada lunes e idempotente por semana ISO.
- **Historial diferenciado** (público, personal y administrativo) + **Centro de notificaciones** con revelación animada de nuevas cartas.

---

## Stack tecnológico (100% Free Tier)

| Capa               | Tecnología                                                                  |
| ------------------ | --------------------------------------------------------------------------- |
| Frontend           | React + TypeScript + Vite + Tailwind CSS + TanStack Router + TanStack Query |
| API / Contratos    | tRPC (tipado extremo a extremo) + Zod                                       |
| Backend Serverless | Cloudflare Workers (incluye Cron Trigger semanal)                           |
| Persistencia       | Cloudflare D1 (SQLite) + Drizzle ORM                                        |
| Recursos gráficos  | Estáticos de Pages y emblema de respaldo local; staging no necesita R2       |
| Hosting Frontend   | Cloudflare Pages                                                            |

---

## Estructura prevista del monorepo

```text
munchinking-league/
├── apps/
│   ├── web/          # SPA React + PWA (Cloudflare Pages)
│   └── api/          # Servidor tRPC + Cron semanal (Cloudflare Workers)
├── packages/
│   ├── domain/       # Entidades y reglas puras del juego
│   ├── shared/       # Tipos, enums y esquemas Zod compartidos
│   └── config/       # Configuraciones base de TS / ESLint
├── db/
│   ├── schema/       # Esquemas Drizzle ORM
│   ├── migrations/   # Migraciones SQL versionadas para D1
│   └── seed/         # Semillas de desarrollo y catálogo de cartas
└── docs/             # Especificación funcional, técnica y plan de ejecución
```

---

## Documentación completa

Consulta el índice maestro en [`docs/README.md`](./docs/README.md):

- [`docs/00-glossary.md`](./docs/00-glossary.md) — Lenguaje ubicuo del dominio.
- [`docs/01-user-flows-and-stories.md`](./docs/01-user-flows-and-stories.md) — Flujos de usuario e historias con criterios de aceptación.
- [`docs/02-functional-specification.md`](./docs/02-functional-specification.md) — Especificación funcional del MVP.
- [`docs/03-architecture.md`](./docs/03-architecture.md) — Arquitectura por capas, seguridad y concurrencia en D1.
- [`docs/04-domain-model.md`](./docs/04-domain-model.md) — Modelo de dominio e invariantes.
- [`docs/05-data-model.md`](./docs/05-data-model.md) — Modelo relacional SQLite / Drizzle ORM.
- [`docs/06-api-contract.md`](./docs/06-api-contract.md) — Contrato completo de procedimientos tRPC.
- [`docs/07-project-structure.md`](./docs/07-project-structure.md) — Organización detallada de paquetes y capas.
- [`docs/08-design-system.md`](./docs/08-design-system.md) — Sistema de diseño, anatomía de cartas, rarezas y PWA.
- [`docs/09-card-catalog-and-templates.md`](./docs/09-card-catalog-and-templates.md) — Plantillas de WhatsApp y catálogo oficial T26/27 (33 cartas).
- [`docs/10-roadmap-and-execution-plan.md`](./docs/10-roadmap-and-execution-plan.md) — Plan de infraestructura Cloudflare y ejecución por fases.
- [`docs/11-manual-puesta-a-produccion.md`](./docs/11-manual-puesta-a-produccion.md) — **Manual paso a paso de puesta a producción** (desde staging hasta Go-Live).
- [`docs/12-manual-mantenimiento-actual.md`](./docs/12-manual-mantenimiento-actual.md) — **Manual de mantenimiento de la aplicación actual** (local y staging/`develop`).
- [`docs/13-manual-mantenimiento-final.md`](./docs/13-manual-mantenimiento-final.md) — **Manual de mantenimiento de la aplicación final** (operación en producción).

---

## Estado actual (03/12/2026)

El proyecto tiene **Fases 1 a 5 completas y desplegadas en staging** (`develop`), con **295/295 pruebas en verde** (21 suites Vitest) y el catálogo oficial **Temporada 2026/2027** operativo (33 cartas, 71 copias: 11 comunes × 3, 16 raras × 2, 6 épicas × 1):

- **Frontend Staging (Pages Preview):** [https://develop.munchinking-league.pages.dev](https://develop.munchinking-league.pages.dev/login) con proxy mismo origen `/trpc/*` al Worker `munchinking-api-staging`.
- **Funcionalidades activas en staging:** acceso y cambio de contraseña (`/profile`), mano privada en abanico con animación de tiradas, reglas locales de Mus/escudos/ventanas horarias, biblioteca de 33 cartas con ilustraciones WebP empaquetadas en Vite (13 ilustraciones propias + 20 con tinta oficial por defecto), historial público y personal, notificaciones con revelación animada, y panel `/admin` (reparto semanal, entrega dirigida, auditoría y devoluciones, comunicados, alta de mánagers y calendario oficial).
- **Automatización semanal verificada en staging:** cron `30 6 * * MON` (sincronización del calendario LaLiga desde Biwenger) y cron `0 7 * * MON` (reparto semanal automático ejecutado con éxito en `2026-W49`).
- **Pendiente para Producción:** aprovisionar `munchinking-db`, `munchinking-api` y `main` en Pages, completar QA en dispositivos físicos y opcionalmente ilustrar las 20 cartas restantes. Todo el detalle paso a paso está en [`docs/11-manual-puesta-a-produccion.md`](./docs/11-manual-puesta-a-produccion.md).

## Arranque rápido en local

Con Node 22+ y Corepack desde la raíz del repositorio:

```powershell
corepack pnpm install --frozen-lockfile
corepack pnpm db:setup:local     # En D1 local nueva (si ya existe, usar db:migrate:local)
corepack pnpm dev:api            # Terminal 1 (http://127.0.0.1:8787)
corepack pnpm dev:web            # Terminal 2 (http://localhost:5173)
```

Verificación completa en local (Windows):

```powershell
corepack pnpm lint
corepack pnpm typecheck
corepack pnpm exec vitest run --maxWorkers=1
corepack pnpm build
```

Las cuentas de semilla (`db/seed/dev.seed.ts`) **solo se utilizan en local**. Para cualquier modificación o despliegue consulta [`docs/12-manual-mantenimiento-actual.md`](./docs/12-manual-mantenimiento-actual.md) y [`docs/13-manual-mantenimiento-final.md`](./docs/13-manual-mantenimiento-final.md).

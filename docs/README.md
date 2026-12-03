# 🃏 Munchinking League — Índice de Documentación

> Documentación funcional, arquitectónica, de diseño y operativa de **Munchinking League**.

---

## Información general

| Campo                | Valor                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------ |
| Proyecto             | Munchinking League                                                                         |
| Versión documental   | 2.0                                                                                        |
| Estado               | Staging desplegado (`develop`), 295 pruebas en verde y manuales de producción/mantenimiento |
| Última actualización | 03/12/2026                                                                                 |

---

## Mapa canónico de documentos (`docs/`)

Todos los documentos siguen una única línea técnica coherente (**Monorepo TypeScript + React/Vite/Tailwind/TanStack + tRPC + Cloudflare Pages/Workers/D1 + Drizzle ORM**) y respetan el lenguaje ubicuo congelado en `00-glossary.md`:

| Orden | Archivo                                                                  | Propósito                                                                                                                              | Estado         |
| ----- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| 00    | [`00-glossary.md`](./00-glossary.md)                                     | Lenguaje ubicuo (`League`, `Season`, `Manager`, `CardDefinition`, `CardCopy`, `CardMovement`, `DistributionBatch`, `TargetType`).      | FROZEN v1.1    |
| 01    | [`01-user-flows-and-stories.md`](./01-user-flows-and-stories.md)         | Mapa de navegación, flujos extremo a extremo e historias de usuario (`HU-01`..`HU-11`) con criterios de aceptación.                    | APPROVED v1.0  |
| 02    | [`02-functional-specification.md`](./02-functional-specification.md)     | Alcance del MVP, reglas del juego, pantallas, casos excepcionales y requisitos no funcionales.                                         | APPROVED v1.1  |
| 03    | [`03-architecture.md`](./03-architecture.md)                             | Arquitectura por capas, seguridad de sesiones en Workers, atomicidad en D1 y Cron semanal.                                             | APPROVED v1.1  |
| 04    | [`04-domain-model.md`](./04-domain-model.md)                             | Entidades, agregados, invariantes, eventos y ciclo de vida de las cartas.                                                              | APPROVED v1.1  |
| 05    | [`05-data-model.md`](./05-data-model.md)                                 | Esquema D1 y registro de mánagers excluidos por mano llena en cada lote semanal.                                                       | v1.3           |
| 06    | [`06-api-contract.md`](./06-api-contract.md)                             | Contrato tRPC: jugadas oficiales e históricas, Espejo, mano y Mus, calendario, cambio de contraseña, administración y reparto.         | v1.5           |
| 07    | [`07-project-structure.md`](./07-project-structure.md)                   | Estructura física del monorepo (`apps/web`, `apps/api`, `packages/domain`, `packages/shared`, `packages/config`, `db/`).               | APPROVED v1.1  |
| 08    | [`08-design-system.md`](./08-design-system.md)                           | Paleta morada oficial, tipografía, anatomía 5:7 de cartas, rarezas accesibles (forma + color), abanico y PWA.                          | APPROVED v1.0  |
| 09    | [`09-card-catalog-and-templates.md`](./09-card-catalog-and-templates.md) | Matriz de las 33 cartas del PDF por página física, decisiones del servidor y del comisionado, mensaje al grupo y activación local.     | v2.0           |
| 10    | [`10-roadmap-and-execution-plan.md`](./10-roadmap-and-execution-plan.md) | Dimensionamiento Cloudflare Free Tier, checklist de infraestructura (Fase 0) y plan de desarrollo por fases (Fases 1–6).               | APPROVED v1.0  |
| 11    | [`11-manual-puesta-a-produccion.md`](./11-manual-puesta-a-produccion.md) | Manual detallado paso a paso para completar el proyecto, aprovisionar producción en Cloudflare, hacer QA móvil y lanzar Go-Live.       | OPERATIVO v1.0 |
| 12    | [`12-manual-mantenimiento-actual.md`](./12-manual-mantenimiento-actual.md) | Manual de mantenimiento del entorno actual (local + staging/`develop`), con recetas paso a paso para cualquier modificación.         | VIGENTE v1.0   |
| 13    | [`13-manual-mantenimiento-final.md`](./13-manual-mantenimiento-final.md) | Manual de mantenimiento y operación de la aplicación final en producción (staging + prod, cambio de temporada, backups, incidentes).   | PRODUCCIÓN v1.0 |

### Documentos técnicos complementarios

- [`calendario-oficial.md`](./calendario-oficial.md) — Agenda de jornadas T26/27, sincronización semanal Biwenger y ventanas de activación.
- [`protecciones-locales.md`](./protecciones-locales.md) — Reglas y vigencia de escudos locales (`Blindaje de Cartas`, `Super-Capitán`, `Alineación Congelada`, `Blindaje de Clausulazos`).
- [`mus-local.md`](./mus-local.md) — Contrato transaccional de la obligación de descarte de Mus.

---

## Orden de lectura recomendado

**Para resolver una jugada:** empezar por la [matriz T26/27](09-card-catalog-and-templates.md). Para un rechazo por horario, escudo o descarte obligatorio, consultar respectivamente [calendario](calendario-oficial.md), [protecciones](protecciones-locales.md) o [Mus](mus-local.md). Los formatos que envía y recibe la interfaz están en el [contrato de API](06-api-contract.md).

**Para operar, modificar o lanzar la aplicación:**

1. **Negocio y producto:** `00-glossary.md` → `02-functional-specification.md` → `01-user-flows-and-stories.md` → `09-card-catalog-and-templates.md`.
2. **Diseño y experiencia móvil:** `08-design-system.md`.
3. **Ingeniería y datos:** `03-architecture.md` → `04-domain-model.md` → `05-data-model.md` → `06-api-contract.md` → `07-project-structure.md`.
4. **Puesta a producción y mantenimiento:** `10-roadmap-and-execution-plan.md` → `11-manual-puesta-a-produccion.md` → `12-manual-mantenimiento-actual.md` → `13-manual-mantenimiento-final.md`.

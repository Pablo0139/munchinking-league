import type { D1Database, D1PreparedStatement } from '@cloudflare/workers-types';
import { z } from 'zod';
import { changesOf } from './data';
import { listCalendar } from './season-calendar';

/** Weekly review of the official LaLiga fixtures (Monday 06:30 UTC, before the 07:00 distribution). */
export const OFFICIAL_CALENDAR_CRON = '30 6 * * MON';
/** Public Biwenger API: the platform the league plays on, which serves the LaLiga fixtures. */
const SOURCE = 'https://cf.biwenger.com/api/v2';
const COMPETITION = 'la-liga';
/** Estimated time from the last kick-off to the final whistle. Stored only as a planned end. */
const MATCH_SPAN_MS = 2 * 3_600_000;

export class OfficialCalendarError extends Error {}
export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;
export interface OfficialCalendarSummary {
  inserted: number; updated: number; unchanged: number;
  /** Admin-confirmed ends, rounds without dated games and writes that lost a race. */
  skipped: number;
  /** Rounds whose official window cannot be ordered against the others; never loaded. */
  outOfOrder: number[];
}
interface OfficialWindow { roundNumber: number; firstStart: string; lastStart: string; endAt: string }

const seasonSchema = z.object({ data: z.object({ season: z.object({
  name: z.string(),
  rounds: z.array(z.object({ id: z.number().int().positive(), name: z.string(), part: z.number().nullish() }))
}) }) });
// A round request also returns the games moved to its postponed parts. Only rounds that have
// such parts label each game with its own `round`; without it the game belongs to the request.
const roundSchema = z.object({ data: z.object({ games: z.array(z.object({
  date: z.number().int().positive().nullish(), round: z.object({ id: z.number().int().positive() }).nullish()
})) }) });

async function getJson<T>(fetcher: Fetcher, path: string, schema: z.ZodType<T>): Promise<T> {
  const response = await fetcher(`${SOURCE}${path}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new OfficialCalendarError(`El calendario oficial respondió ${response.status}.`);
  const parsed = schema.safeParse(await response.json());
  if (!parsed.success) throw new OfficialCalendarError('El calendario oficial devolvió un formato inesperado.');
  return parsed.data;
}

const seasonYears = (name: string) => {
  const m = /(\d{4})\D+(\d{2}|\d{4})\b/.exec(name);
  return m ? `${m[1]!.slice(-2)}/${m[2]!.slice(-2)}` : null;
};

/**
 * Keeps the longest run of rounds that is chronological in round-number order and
 * non-overlapping. Rounds outside it (e.g. one mostly postponed round with two early
 * games) cannot be ordered, so the evaluator would flag every neighbour as ambiguous.
 */
function chronologicalRounds(windows: readonly OfficialWindow[]): OfficialWindow[] {
  const run: number[] = [], from: number[] = [];
  windows.forEach((w, i) => {
    run[i] = 1; from[i] = -1;
    for (let j = 0; j < i; j++) {
      if (windows[j]!.endAt <= w.firstStart && run[j]! + 1 > run[i]!) { run[i] = run[j]! + 1; from[i] = j; }
    }
  });
  const kept: OfficialWindow[] = [];
  for (let i = run.indexOf(Math.max(...run)); i >= 0; i = from[i]!) kept.unshift(windows[i]!);
  return kept;
}

/**
 * Loads every regular round of the official calendar into the season agenda.
 * The window of a round comes only from its original games: fixtures postponed to other
 * dates never define a matchday. Rows whose end was confirmed by an admin (`actual`) are
 * never modified. All writes go in one atomic batch.
 */
export async function syncOfficialCalendar(
  db: D1Database, season: { id: string; name: string }, fetcher: Fetcher = fetch
): Promise<OfficialCalendarSummary> {
  const { data } = await getJson(fetcher, `/competitions/${COMPETITION}/data?lang=es`, seasonSchema);
  const official = seasonYears(data.season.name);
  if (!official || official !== seasonYears(season.name)) {
    throw new OfficialCalendarError(`La temporada oficial (${data.season.name}) no coincide con la activa (${season.name}).`);
  }
  const summary: OfficialCalendarSummary = { inserted: 0, updated: 0, unchanged: 0, skipped: 0, outOfOrder: [] };
  const regular = new Map<number, number>();
  for (const round of data.season.rounds) {
    const roundNumber = Number(/^(?:Jornada|Round) (\d{1,2})$/i.exec(round.name.trim())?.[1]);
    // Postponed fixtures come as extra partial rounds.
    if (!round.part && roundNumber && !regular.has(roundNumber)) regular.set(roundNumber, round.id);
  }

  const windows: OfficialWindow[] = [];
  for (const [roundNumber, roundId] of [...regular].sort((a, b) => a[0] - b[0])) {
    const { data: { games } } = await getJson(fetcher, `/rounds/${COMPETITION}/${roundId}?lang=es`, roundSchema);
    const starts = games.flatMap(g => ((g.round?.id ?? roundId) === roundId && g.date ? [g.date * 1000] : []));
    if (!starts.length) { summary.skipped++; continue; }
    const last = Math.max(...starts);
    windows.push({
      roundNumber, firstStart: new Date(Math.min(...starts)).toISOString(),
      lastStart: new Date(last).toISOString(), endAt: new Date(last + MATCH_SPAN_MS).toISOString()
    });
  }

  const kept = chronologicalRounds(windows);
  summary.outOfOrder = windows.filter(w => !kept.includes(w)).map(w => w.roundNumber);
  const stored = new Map((await listCalendar(db, season.id)).map(r => [r.roundNumber, r]));
  const statements: D1PreparedStatement[] = [];
  const outcome: ('inserted' | 'updated')[] = [];
  for (const w of kept) {
    const current = stored.get(w.roundNumber);
    if (current?.endKind === 'actual') { summary.skipped++; continue; }
    if (current && current.firstStart === w.firstStart && current.lastStart === w.lastStart && current.endAt === w.endAt) {
      summary.unchanged++; continue;
    }
    statements.push(current
      ? db.prepare(`UPDATE season_round_calendar SET first_start = ?, last_start = ?, end_at = ?, revision = revision + 1
          WHERE season_id = ? AND round_number = ? AND revision = ? AND end_kind = 'planned'`)
        .bind(w.firstStart, w.lastStart, w.endAt, season.id, w.roundNumber, current.revision)
      : db.prepare(`INSERT INTO season_round_calendar (season_id, round_number, first_start, last_start, end_at, end_kind)
          VALUES (?, ?, ?, ?, ?, 'planned') ON CONFLICT(season_id, round_number) DO NOTHING`)
        .bind(season.id, w.roundNumber, w.firstStart, w.lastStart, w.endAt));
    outcome.push(current ? 'updated' : 'inserted');
  }
  if (statements.length) {
    (await db.batch(statements)).forEach((result, i) => {
      if (changesOf(result) === 1) summary[outcome[i]!]++;
      else summary.skipped++;
    });
  }
  return summary;
}

/** Cron entry point: reviews the active season of the first league, like the weekly distribution. */
export async function syncActiveSeasonCalendar(db: D1Database, fetcher?: Fetcher): Promise<OfficialCalendarSummary | null> {
  const season = await db.prepare(
    `SELECT s.id, s.name FROM season s INNER JOIN league l ON l.id = s.league_id
     WHERE s.is_active = 1 ORDER BY l.created_at LIMIT 1`
  ).first<{ id: string; name: string }>();
  return season ? syncOfficialCalendar(db, season, fetcher) : null;
}

import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import {
  OFFICIAL_CALENDAR_CRON, OfficialCalendarError, syncActiveSeasonCalendar, syncOfficialCalendar, type Fetcher
} from '../apps/api/src/services/official-calendar-sync';
import { listCalendar } from '../apps/api/src/services/season-calendar';
import { useTestWorker } from './worker-fixture';

const { database } = useTestWorker();

const at = (iso: string) => Date.parse(iso) / 1000;
interface FakeRound { id: number; name: string; part?: number; games: { round: number | null; date: number | null }[] }
function official(rounds: FakeRound[], seasonName = 'Temporada 2026/2027'): { fetcher: Fetcher; calls: string[] } {
  const calls: string[] = [];
  const fetcher: Fetcher = async url => {
    calls.push(url);
    const json = (data: unknown) => Response.json({ status: 200, data });
    if (url.includes('/competitions/la-liga/data')) {
      return json({ season: { name: seasonName, rounds: rounds.map(({ id, name, part }) => ({ id, name, part })) } });
    }
    const round = rounds.find(r => url.includes(`/rounds/la-liga/${r.id}?`));
    return round ? json({ games: round.games.map(g => ({ date: g.date, ...(g.round && { round: { id: g.round } }) })) }) : new Response('', { status: 404 });
  };
  return { fetcher, calls };
}
const game = (round: number | null, iso: string | null) => ({ round, date: iso ? at(iso) : null });

// Only rounds with postponed parts label their games with a `round` (ids 1 and 91 here).
const calendar = [
  // The postponed game (round 91) is part of round 1's response but must not stretch its window.
  { id: 1, name: 'Jornada 1', games: [game(1, '2026-08-15T15:30:00Z'), game(1, '2026-08-16T19:00:00Z'), game(91, '2026-09-30T18:00:00Z')] },
  { id: 91, name: 'Jornada 1 (aplazada)', part: 2, games: [game(91, '2026-09-30T18:00:00Z')] },
  { id: 2, name: 'Jornada 2', games: [game(null, '2026-08-22T17:00:00Z'), game(null, '2026-08-23T19:00:00Z')] },
  { id: 3, name: 'Jornada 3', games: [game(null, null), game(null, null)] },
  { id: 4, name: 'Jornada 4', games: [game(null, '2026-08-29T17:00:00Z')] },
  // Out of order: starts before rounds 2 and 4, so it cannot be placed in the agenda.
  { id: 5, name: 'Jornada 5', games: [game(null, '2026-08-20T17:00:00Z')] },
  { id: 6, name: 'Jornada 6', games: [game(null, '2026-09-05T17:00:00Z'), game(null, '2026-09-06T17:00:00Z')] },
  { id: 7, name: 'Copa del Rey', games: [game(null, '2026-09-10T17:00:00Z')] }
];

it('mantiene la cron semanal del calendario registrada en wrangler', () => {
  expect(readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8')).toContain(`"${OFFICIAL_CALENDAR_CRON}"`);
});

it('carga solo partidos originales, ignora huecos y desorden, y no duplica ni pisa fines confirmados', async () => {
  const db = await database();
  const season = (await db.prepare('SELECT id, name FROM season WHERE is_active = 1').first<{ id: string; name: string }>())!;
  const rows = () => listCalendar(db, season.id);
  expect(await rows()).toEqual([]);

  const first = await syncActiveSeasonCalendar(db, official(calendar).fetcher);
  expect(first).toEqual({ inserted: 4, updated: 0, unchanged: 0, skipped: 1, outOfOrder: [5] });
  expect(await rows()).toEqual([
    { roundNumber: 1, firstStart: '2026-08-15T15:30:00.000Z', lastStart: '2026-08-16T19:00:00.000Z', endAt: '2026-08-16T21:00:00.000Z', endKind: 'planned', revision: 1 },
    { roundNumber: 2, firstStart: '2026-08-22T17:00:00.000Z', lastStart: '2026-08-23T19:00:00.000Z', endAt: '2026-08-23T21:00:00.000Z', endKind: 'planned', revision: 1 },
    { roundNumber: 4, firstStart: '2026-08-29T17:00:00.000Z', lastStart: '2026-08-29T17:00:00.000Z', endAt: '2026-08-29T19:00:00.000Z', endKind: 'planned', revision: 1 },
    { roundNumber: 6, firstStart: '2026-09-05T17:00:00.000Z', lastStart: '2026-09-06T17:00:00.000Z', endAt: '2026-09-06T19:00:00.000Z', endKind: 'planned', revision: 1 }
  ]);

  // Second run without changes touches nothing.
  expect(await syncOfficialCalendar(db, season, official(calendar).fetcher))
    .toEqual({ inserted: 0, updated: 0, unchanged: 4, skipped: 1, outOfOrder: [5] });

  // A time change is applied once and bumps the revision; a confirmed end is left untouched.
  await db.prepare("UPDATE season_round_calendar SET end_kind = 'actual' WHERE season_id = ? AND round_number = 4").bind(season.id).run();
  const moved = calendar.map(r => r.id === 2 ? { ...r, games: [game(null, '2026-08-22T19:00:00Z'), game(null, '2026-08-23T19:00:00Z')] }
    : r.id === 4 ? { ...r, games: [game(null, '2026-08-30T17:00:00Z')] } : r);
  expect(await syncOfficialCalendar(db, season, official(moved).fetcher))
    .toEqual({ inserted: 0, updated: 1, unchanged: 2, skipped: 2, outOfOrder: [5] });
  const byRound = new Map((await rows()).map(r => [r.roundNumber, r]));
  expect(byRound.get(2)).toMatchObject({ firstStart: '2026-08-22T19:00:00.000Z', revision: 2, endKind: 'planned' });
  expect(byRound.get(4)).toMatchObject({ firstStart: '2026-08-29T17:00:00.000Z', revision: 1, endKind: 'actual' });
});

it('rechaza otra temporada o una respuesta defectuosa sin escribir nada', async () => {
  const db = await database();
  const season = (await db.prepare('SELECT id, name FROM season WHERE is_active = 1').first<{ id: string; name: string }>())!;
  const before = await listCalendar(db, season.id);
  const down: Fetcher = async () => new Response('', { status: 503 });
  const malformed: Fetcher = async () => Response.json({ data: { season: { name: 'Temporada 2026/2027' } } });
  await expect(syncOfficialCalendar(db, season, official(calendar, 'Temporada 2027/2028').fetcher)).rejects.toThrow(OfficialCalendarError);
  await expect(syncOfficialCalendar(db, season, down)).rejects.toThrow(/503/);
  await expect(syncOfficialCalendar(db, season, malformed)).rejects.toThrow(/formato inesperado/);
  expect(await listCalendar(db, season.id)).toEqual(before);
});

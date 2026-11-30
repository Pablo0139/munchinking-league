import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { deterministicUuid, leagueId, seasonId } from '../db/seed/catalog.sql';
import { MAX_HAND_SIZE } from '../packages/shared/src/index';
import { useTestWorker } from './worker-fixture';

describe.sequential('admin: reparto dirigido', () => {
  const { database, login, ok, rpc } = useTestWorker();
  const id = (key: string) => deterministicUuid(`targeted-deal-test:${key}`);
  const managerId = deterministicUuid('manager:zacarias');
  const rival = deterministicUuid('manager:contratodo');
  const adminId = deterministicUuid('user:admin');
  const foreignLeague = id('league'), foreignSeason = id('season'), archived = id('archive');
  const stamp = '2026-11-17T12:00:00.000Z';
  let admin: string, manager: string;
  let card: string, other: string, disabled: string, cardName: string;
  let db: Awaited<ReturnType<typeof database>>;
  const stmt = (sql: string, ...args: (string | number | null)[]) => db.prepare(sql).bind(...args);
  const copy = (key: string, def = card, season = seasonId, owner: string | null = null) => stmt(
    `INSERT INTO card_copy (id, season_id, card_definition_id, current_manager_id, location, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`, id(key), season, def, owner, owner ? 'HAND' : 'DECK', stamp);
  const request = (key = 'request') => ({ requestId: id(key), seasonId, managerId, cardDefinitionId: card });
  type Deal = ReturnType<typeof request>;
  const post = (input: Deal, cookie = admin) => rpc('admin.dealCard', 'POST', cookie, input);
  const options = () => ok('admin.dealOptions', 'GET', admin);

  beforeAll(async () => {
    db = await database();
    admin = await login('admin', 'ADMIN');
    manager = await login('zacarias');
    const defs = await db.prepare('SELECT id, name FROM card_definition WHERE is_enabled = 1 ORDER BY id LIMIT 3').all();
    expect(defs.results).toHaveLength(3);
    [{ id: card, name: cardName }, { id: other }, { id: disabled }] = defs.results;
    await db.batch([
      stmt('INSERT INTO league (id, name, created_at) VALUES (?, ?, ?)', foreignLeague, 'Otra liga QA', stamp),
      stmt('INSERT INTO season (id, league_id, name, is_active, created_at) VALUES (?, ?, ?, 1, ?)', foreignSeason, foreignLeague, 'Otra activa', stamp),
      stmt('INSERT INTO season (id, league_id, name, is_active, created_at) VALUES (?, ?, ?, 0, ?)', archived, leagueId, 'Archivada', stamp),
      stmt('UPDATE card_definition SET is_enabled = 0 WHERE id = ?', disabled)
    ]);
  });

  beforeEach(async () => {
    // This suite owns its in-memory DB. Rebuild the inventory rather than relying on seed quantities or test order.
    await db.batch([
      db.prepare('DELETE FROM notification'), db.prepare('DELETE FROM card_movement'),
      db.prepare('DELETE FROM distribution_batch'), db.prepare('DELETE FROM card_copy'),
      stmt('UPDATE season SET is_active = 1 WHERE id = ?', seasonId),
      stmt('UPDATE manager SET league_id = ?, is_active = 1 WHERE id = ?', leagueId, managerId),
      stmt('UPDATE user SET is_active = 1 WHERE id = ?', deterministicUuid('user:zacarias')),
      copy('available')
    ]);
  });

  type Row = Record<string, unknown>;
  async function state() {
    const tables = ['card_copy', 'card_movement', 'notification', 'distribution_batch'] as const;
    const rows = await db.batch(tables.map(table => db.prepare(`SELECT * FROM ${table} ORDER BY id`)));
    const [copies, movements, notices, batches]: Row[][] = rows.map((r: { results: Row[] }) => r.results);
    return { copies, movements, notices, batches };
  }

  async function rejectWithoutWrites(input: Deal) {
    const before = await state();
    expect((await post(input)).response.status).toBe(409);
    expect(await state()).toEqual(before);
  }

  // Check the complete delta, including unrelated hands, stock, history, notices and batches.
  async function assertDelivery(before: Awaited<ReturnType<typeof state>>, input: Deal, receipt: { movementId: string; cardCopyId: string }) {
    const { cardCopyId } = receipt;
    expect(receipt).toEqual({ movementId: input.requestId, cardCopyId: expect.any(String) });
    expect(before.copies.find(row => row.id === cardCopyId)).toMatchObject({ season_id: input.seasonId,
      card_definition_id: input.cardDefinitionId, location: 'DECK', current_manager_id: null });
    const after = await state();
    expect(after.copies).toEqual(before.copies.map(row => row.id === cardCopyId
      ? { ...row, location: 'HAND', current_manager_id: input.managerId } : row));
    expect(after.movements.filter(row => row.id !== input.requestId)).toEqual(before.movements);
    expect(after.movements.filter(row => row.id === input.requestId)).toEqual([expect.objectContaining({
      season_id: input.seasonId, card_copy_id: cardCopyId, manager_id: input.managerId, actor_user_id: adminId,
      movement_type: 'DISTRIBUTED', from_location: 'DECK', to_location: 'HAND', distribution_batch_id: null
    })]);
    expect(after.notices.filter(row => row.related_movement_id !== input.requestId)).toEqual(before.notices);
    expect(after.notices.filter(row => row.related_movement_id === input.requestId)).toEqual([expect.objectContaining({
      manager_id: input.managerId, notification_type: 'CARD_DISTRIBUTED'
    })]);
    expect(after.batches).toEqual(before.batches);
    return after;
  }

  it('dealOptions GET sin input: cuenta solo DECK habilitadas de la temporada activa propia', async () => {
    await db.batch([copy('second'), copy('held', card, seasonId, rival), copy('empty', other, seasonId, rival),
      copy('disabled', disabled), copy('archive', card, archived), copy('foreign', other, foreignSeason)]);
    const before = await state();
    expect(await options()).toEqual({ seasonId, cards: [{ cardDefinitionId: card, name: cardName, availableCopies: 2 }] });
    await stmt('UPDATE season SET is_active = 0 WHERE id = ?', seasonId).run();
    expect(await options()).toEqual({ seasonId: null, cards: [] });
    expect(await state()).toEqual(before);
  });

  it.each([401, 403])('ambos procedimientos exigen admin (%i), sin escrituras', async status => {
    const cookie = status === 401 ? '' : manager;
    const before = await state();
    expect((await rpc('admin.dealOptions', 'GET', cookie)).response.status).toBe(status);
    expect((await post(request(), cookie)).response.status).toBe(status);
    expect(await state()).toEqual(before);
  });

  it.each(['mánager inactivo', 'usuario inactivo', 'mánager ajeno', 'temporada ajena', 'temporada archivada',
    'sin temporada activa', 'catálogo deshabilitado', 'sin stock local', 'mano llena', 'mánager inexistente',
    'temporada inexistente', 'definición inexistente'])('409 sin escrituras: %s', async scenario => {
    const input = request();
    switch (scenario) {
      case 'mánager inactivo': await stmt('UPDATE manager SET is_active = 0 WHERE id = ?', managerId).run(); break;
      case 'usuario inactivo': await stmt('UPDATE user SET is_active = 0 WHERE id = (SELECT user_id FROM manager WHERE id = ?)', managerId).run(); break;
      case 'mánager ajeno': await stmt('UPDATE manager SET league_id = ? WHERE id = ?', foreignLeague, managerId).run(); break;
      case 'temporada ajena':
        // Both destination and stock belong to the foreign active league: only admin scope excludes this deal.
        await db.batch([copy('foreign', card, foreignSeason), stmt('UPDATE manager SET league_id = ? WHERE id = ?', foreignLeague, managerId)]);
        input.seasonId = foreignSeason; break;
      case 'temporada archivada': await copy('archive', card, archived).run(); input.seasonId = archived; break;
      case 'sin temporada activa': await stmt('UPDATE season SET is_active = 0 WHERE id = ?', seasonId).run(); break;
      case 'catálogo deshabilitado': await copy('disabled', disabled).run(); input.cardDefinitionId = disabled; break;
      case 'sin stock local':
        await db.batch([copy('held', other, seasonId, rival), copy('archive', other, archived), copy('foreign', other, foreignSeason)]);
        input.cardDefinitionId = other; break;
      case 'mano llena': await db.batch(Array.from({ length: MAX_HAND_SIZE }, (_, i) => copy(`held${i}`, other, seasonId, managerId))); break;
      case 'mánager inexistente': input.managerId = id('missing'); break;
      case 'temporada inexistente': input.seasonId = id('missing'); break;
      case 'definición inexistente': input.cardDefinitionId = id('missing'); break;
    }
    await rejectWithoutWrites(input);
  });

  it('dos requestId distintos entregan dos copias; un replay no entrega otra ni tras volver al mazo', async () => {
    await copy('second').run();
    const a = request('first'), b = request('second-request');
    const initial = await state();
    const first = await ok('admin.dealCard', 'POST', admin, a);
    const once = await assertDelivery(initial, a, first);
    expect(await ok('admin.dealCard', 'POST', admin, a)).toEqual(first);
    expect(await state()).toEqual(once);
    const second = await ok('admin.dealCard', 'POST', admin, b);
    expect(second.cardCopyId).not.toBe(first.cardCopyId);
    await assertDelivery(once, b, second);
    await db.batch([
      stmt("UPDATE card_copy SET location = 'DECK', current_manager_id = NULL WHERE id = ?", first.cardCopyId),
      stmt(`INSERT INTO card_movement (id, season_id, card_copy_id, manager_id, movement_type, from_location, to_location, created_at)
        VALUES (?, ?, ?, ?, 'DISCARDED', 'HAND', 'DECK', ?)`, id('discard'), seasonId, first.cardCopyId, managerId, stamp)
    ]);
    const discarded = await state();
    expect(await ok('admin.dealCard', 'POST', admin, a)).toEqual(first);
    expect(await state()).toEqual(discarded);
  });

  it('requestId ya usado con otro destino o definición no es replay', async () => {
    await db.batch([copy('extra'), copy('different', other)]);
    const input = request();
    await ok('admin.dealCard', 'POST', admin, input);
    await rejectWithoutWrites({ ...input, managerId: rival });
    await rejectWithoutWrites({ ...input, cardDefinitionId: other });
  });

  it('requestId de un reparto por lote no se admite como recibo de reparto dirigido', async () => {
    const input = request();
    await db.batch([
      copy('batch-copy', card, seasonId, managerId),
      stmt(`INSERT INTO distribution_batch (id, season_id, week_key, trigger_source, triggered_by_user_id,
        distributed_count, skipped_full_hand_count, created_at) VALUES (?, ?, '2026-W47', 'ADMIN', ?, 1, 0, ?)`, id('batch'), seasonId, adminId, stamp),
      stmt(`INSERT INTO card_movement (id, season_id, card_copy_id, manager_id, actor_user_id, movement_type,
        from_location, to_location, distribution_batch_id, created_at) VALUES (?, ?, ?, ?, ?, 'DISTRIBUTED', 'DECK', 'HAND', ?, ?)`,
      input.requestId, seasonId, id('batch-copy'), managerId, adminId, id('batch'), stamp)
    ]);
    await rejectWithoutWrites(input);
  });

  it('la entrega aparece en la mano, el aviso y la auditoría; no revela la carta en el historial público ni consume el reparto semanal', async () => {
    const input = request();
    const result = await ok('admin.dealCard', 'POST', admin, input);
    const hand = await ok('manager.getHand', 'GET', manager);
    expect(hand.cards).toEqual([expect.objectContaining({ cardCopyId: result.cardCopyId,
      definition: expect.objectContaining({ id: card, name: cardName }) })]);
    const notices = await ok('notifications.list', 'GET', manager, {});
    expect(notices.items).toEqual([expect.objectContaining({ relatedMovementId: input.requestId,
      isRead: false, card: expect.objectContaining({ name: cardName }) })]);
    const audit = await ok('admin.history', 'GET', admin, { managerId });
    expect(audit.items).toEqual([expect.objectContaining({ id: input.requestId, actorUserId: adminId,
      notes: 'Entrega dirigida', cardName, distributionBatchId: null })]);
    expect((await ok('history.public', 'GET', manager, {})).items).toEqual([]);
    expect(await ok('distribution.status', 'GET', admin)).toMatchObject({ alreadyExecuted: false, weekBatchCount: 0 });
    await copy('weekly-copy', other).run();
    expect(await ok('distribution.execute', 'POST', admin, { seasonId })).toMatchObject({ distributed: 1 });
    expect(await ok('distribution.status', 'GET', admin)).toMatchObject({ alreadyExecuted: true, weekBatchCount: 1 });
  });

  it.each(['última copia', 'última plaza', 'mismo requestId'])('concurrencia: %s', async scenario => {
    const a = request('race-a');
    const b = scenario === 'mismo requestId' ? a : request('race-b');
    if (scenario === 'última copia') b.managerId = rival;
    else if (scenario === 'última plaza') {
      b.cardDefinitionId = other;
      await db.batch([copy('second', other), ...Array.from({ length: MAX_HAND_SIZE - 1 }, (_, i) => copy(`held${i}`, disabled, seasonId, managerId))]);
    } else await copy('second').run(); // A duplicate write would otherwise be masked by exhaustion.
    const before = await state();
    const attempts = [a, b];
    const replies = await Promise.all(attempts.map(input => post(input)));
    const statuses = replies.map(r => r.response.status);
    expect([...statuses].sort()).toEqual(scenario === 'mismo requestId' ? [200, 200] : [200, 409]);
    const winner = statuses.indexOf(200);
    const receipt = replies[winner].body.result.data;
    if (scenario === 'mismo requestId') expect(replies[1].body.result.data).toEqual(receipt);
    await assertDelivery(before, attempts[winner], receipt);
  });
});
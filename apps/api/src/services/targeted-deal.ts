import type { D1Database } from '@cloudflare/workers-types';
import { MAX_HAND_SIZE, type DealCardInput } from '@munchinking/shared';
import { TRPCError } from '@trpc/server';
import { newId, nowIso } from '../utils/ids';
import { getActiveSeason } from './data';

type AvailableCard = { cardDefinitionId: string; name: string; availableCopies: number };
type Receipt = { movementId: string; cardCopyId: string };

export async function getDealOptions(db: D1Database, leagueId: string) {
  const season = await getActiveSeason(db, leagueId);
  if (!season) return { seasonId: null, cards: [] as AvailableCard[] };
  const { results } = await db.prepare(
    `SELECT d.id AS cardDefinitionId, d.name, COUNT(*) AS availableCopies
     FROM card_copy c JOIN card_definition d ON d.id = c.card_definition_id
     WHERE c.season_id = ? AND c.location = 'DECK' AND c.current_manager_id IS NULL AND d.is_enabled = 1
     GROUP BY d.id ORDER BY d.name COLLATE NOCASE, d.id`
  ).bind(season.id).all<AvailableCard>();
  return { seasonId: season.id, cards: results };
}

export async function dealCard(db: D1Database, leagueId: string, actor: string, input: DealCardInput): Promise<Receipt> {
  const { requestId, seasonId, managerId, cardDefinitionId } = input;
  const created = nowIso();
  // The movement PK is the idempotency key. Stock selection, hand capacity and writes share one transaction;
  // unlike weekly distributions, this grant never needs a distribution_batch row.
  const [, , , receipt] = await db.batch<Receipt>([
    db.prepare(
      `INSERT INTO card_movement (id, season_id, card_copy_id, manager_id, actor_user_id,
         movement_type, from_location, to_location, notes, created_at)
       SELECT ?, s.id, c.id, m.id, ?, 'DISTRIBUTED', 'DECK', 'HAND', 'Entrega dirigida', ?
       FROM season s JOIN manager m ON m.league_id = s.league_id
       JOIN user u ON u.id = m.user_id JOIN card_copy c ON c.season_id = s.id
       JOIN card_definition d ON d.id = c.card_definition_id
       WHERE s.id = ? AND s.league_id = ? AND s.is_active = 1 AND m.id = ? AND m.is_active = 1 AND u.is_active = 1
         AND d.id = ? AND d.is_enabled = 1 AND c.location = 'DECK' AND c.current_manager_id IS NULL
         AND (SELECT COUNT(*) FROM card_copy h WHERE h.season_id = s.id AND h.current_manager_id = m.id AND h.location = 'HAND') < ?
       ORDER BY c.id LIMIT 1 ON CONFLICT(id) DO NOTHING`
    ).bind(requestId, actor, created, seasonId, leagueId, managerId, cardDefinitionId, MAX_HAND_SIZE),
    // changes() gates each dependent write on a *new* movement, never on a receipt found during a replay.
    db.prepare(
      `UPDATE card_copy SET location = 'HAND', current_manager_id = ?
       WHERE id = (SELECT card_copy_id FROM card_movement WHERE id = ?) AND changes() = 1`
    ).bind(managerId, requestId),
    db.prepare(
      `INSERT INTO notification (id, manager_id, notification_type, title, message, related_movement_id, created_at)
       SELECT ?, ?, 'CARD_DISTRIBUTED', 'El administrador te ha entregado una carta',
         'Tienes una carta nueva en la mano. Pulsa para descubrirla.', ?, ? WHERE changes() = 1`
    ).bind(newId(), managerId, requestId, created),
    db.prepare(
      `SELECT m.id AS movementId, m.card_copy_id AS cardCopyId FROM card_movement m
       JOIN card_copy c ON c.id = m.card_copy_id JOIN season s ON s.id = m.season_id
       WHERE m.id = ? AND m.season_id = ? AND s.league_id = ? AND m.manager_id = ? AND m.actor_user_id = ?
         AND c.card_definition_id = ? AND m.movement_type = 'DISTRIBUTED' AND m.distribution_batch_id IS NULL`
    ).bind(requestId, seasonId, leagueId, managerId, actor, cardDefinitionId)
  ]);
  const result = receipt?.results[0];
  if (!result) throw new TRPCError({ code: 'CONFLICT',
    message: 'No se pudo entregar la carta. Revisa la temporada, las copias disponibles y el espacio en la mano del destinatario.' });
  return result;
}
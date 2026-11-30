import { MAX_HAND_SIZE } from '@munchinking/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TRPCClientError } from '@trpc/client';
import { useRef, useState, type FormEvent } from 'react';
import { trpcClient } from '../../lib/trpc';
import { DetailDialog, PanelError, tableKey } from '../table/shared';
import { refreshAdmin, type AdminRoster } from './adminData';

type DealInput = Parameters<typeof trpcClient.admin.dealCard.mutate>[0];
type Attempt = { input: DealInput; cardName: string; recipientName: string };

export function TargetedDeal({ managerId, roster }: { managerId: string; roster?: AdminRoster }) {
  const client = useQueryClient();
  const options = useQuery({
    queryKey: [...tableKey(managerId), 'admin', 'dealOptions'],
    queryFn: ({ signal }) => trpcClient.admin.dealOptions.query(undefined, { signal }),
  });
  const deal = useMutation({
    mutationFn: (input: DealInput) => trpcClient.admin.dealCard.mutate(input),
    retry: false, networkMode: 'always',
  });
  const [cardId, setCardId] = useState('');
  const [recipientId, setRecipientId] = useState('');
  const [attempt, setAttempt] = useState<Attempt>();
  const [open, setOpen] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const lock = useRef(false);

  const seasonId = options.isSuccess ? options.data.seasonId : null;
  const cards = options.data?.cards ?? [];
  const active = roster?.filter(member => member.isActive);
  const card = cards.find(item => item.cardDefinitionId === cardId && item.availableCopies > 0);
  const recipient = active?.find(member => member.id === recipientId && member.handCount < MAX_HAND_SIZE);

  function review(event: FormEvent) {
    event.preventDefault();
    if (attempt || lock.current || !seasonId || !card || !recipient) return;
    setFeedback('');
    setAttempt({
      input: { requestId: crypto.randomUUID(), seasonId, managerId: recipient.id, cardDefinitionId: card.cardDefinitionId },
      cardName: card.name, recipientName: recipient.displayName,
    });
    setOpen(true);
  }

  function close() {
    if (lock.current) return;
    setOpen(false);
    if (!uncertain) setAttempt(undefined);
  }

  async function refresh() {
    try { await refreshAdmin(client, managerId); }
    catch { setFeedback(previous => `${previous} No se pudieron actualizar todos los datos. Revisa la auditoría.`); }
  }

  async function confirm() {
    if (!attempt || lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      // Replay the confirmed input, even if that very delivery exhausted the stock or filled the hand.
      await deal.mutateAsync(attempt.input);
      setFeedback(`Se ha entregado «${attempt.cardName}» a ${attempt.recipientName}.`);
      setCardId(''); setRecipientId('');
      await refresh();
    } catch (error) {
      const data = error instanceof TRPCClientError ? error.data : undefined;
      if (data?.code === 'CONFLICT' || data?.httpStatus === 409) {
        setFeedback('No se ha entregado la carta. Comprueba si quedan copias, si el mánager tiene sitio en la mano y si la temporada sigue activa.');
        await refresh();
      } else if (data?.code === 'UNAUTHORIZED' || data?.code === 'FORBIDDEN') {
        setFeedback('No se ha autorizado la solicitud. Comprueba tu sesión de administración.');
        if (uncertain) return;
      } else if (!uncertain && ['BAD_REQUEST', 'NOT_FOUND', 'PRECONDITION_FAILED'].includes(data?.code)) {
        setFeedback('No se puede realizar la entrega con esta selección. Revisa la temporada, la carta y el destinatario.');
      } else {
        setUncertain(true);
        return;
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
    setOpen(false); setAttempt(undefined); setUncertain(false);
  }

  return <section className="ml-panel" aria-label="Entrega dirigida">
    <h2>Entrega dirigida</h2>
    <p>Entrega una copia del mazo a un mánager. No crea un lote ni sustituye el reparto semanal.</p>
    <p role="status">{feedback}</p>
    {options.isPending && <p role="status">Cargando cartas…</p>}
    {options.isError && <PanelError retry={() => void options.refetch()} />}
    {options.isSuccess && !seasonId && <p>No hay temporada activa.</p>}
    {seasonId && <form className="ml-admin-form" onSubmit={review}>
      {!cards.some(item => item.availableCopies > 0) && <p>No quedan copias disponibles en el mazo.</p>}
      <label className="ml-field">Carta
        <select required value={cardId} disabled={!!attempt || !cards.length} onChange={e => setCardId(e.target.value)}>
          <option value="">Elige una carta</option>
          {cards.map(item => <option key={item.cardDefinitionId} value={item.cardDefinitionId} disabled={item.availableCopies < 1}>
            {item.name} · {item.availableCopies} {item.availableCopies === 1 ? 'copia' : 'copias'}
          </option>)}
        </select>
      </label>
      {!active ? <p role="status">La lista de destinatarios aún no está disponible.</p>
        : !active.length ? <p>No hay mánagers activos.</p>
          : active.every(member => member.handCount >= MAX_HAND_SIZE) && <p>Todos los mánagers activos tienen la mano llena.</p>}
      <label className="ml-field">Destinatario
        <select required value={recipientId} disabled={!!attempt || !active?.length} onChange={e => setRecipientId(e.target.value)}>
          <option value="">Elige un mánager</option>
          {active?.map(member => <option key={member.id} value={member.id} disabled={member.handCount >= MAX_HAND_SIZE}>
            {member.displayName} · mano {member.handCount}/{MAX_HAND_SIZE}{member.handCount >= MAX_HAND_SIZE ? ' (llena)' : ''}
          </option>)}
        </select>
      </label>
      <button className="ml-primary" type="submit" disabled={!!attempt || !card || !recipient}>Entregar carta</button>
    </form>}
    {attempt && uncertain && !open && <div>
      <p role="status">Entrega sin verificar: «{attempt.cardName}» a {attempt.recipientName}. Revisa la auditoría antes de iniciar otra.</p>
      <div className="ml-admin-actions">
        <button type="button" onClick={() => setOpen(true)}>Retomar el mismo intento</button>
        <button type="button" onClick={() => { setUncertain(false); setAttempt(undefined); setFeedback('Intento cerrado sin reenviar la solicitud.'); }}>Ya revisé la auditoría: cerrar intento</button>
      </div>
    </div>}
    {open && attempt && <DetailDialog kicker="Entrega dirigida" title="Confirmar entrega" busy={busy} onClose={close}>
      <p>¿Entregar una copia de <strong>{attempt.cardName}</strong> a <strong>{attempt.recipientName}</strong>?</p>
      {uncertain && <p role="alert">No se pudo confirmar el resultado. Puedes reintentar la misma entrega sin duplicarla o revisar la auditoría.</p>}
      <div className="ml-admin-actions" aria-busy={busy}>
        {uncertain ? !busy && <a href="#auditoria" onClick={() => { close(); void refresh(); }}>Revisar auditoría</a>
          : <button type="button" disabled={busy} onClick={close}>Cancelar</button>}
        <button className="ml-primary" type="button" disabled={busy} onClick={() => void confirm()}>
          {busy ? 'Enviando…' : uncertain ? 'Reintentar la misma entrega' : 'Confirmar entrega'}
        </button>
      </div>
    </DetailDialog>}
  </section>;
}
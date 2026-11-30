import { MAX_PASSWORD_LENGTH } from '@munchinking/shared';
import { useQueryClient } from '@tanstack/react-query';
import { TRPCClientError } from '@trpc/client';
import { useRef, useState, type FormEvent } from 'react';
import { isUnauthorized, leaveSession } from '../../lib/session';
import { trpcClient } from '../../lib/trpc';
import { refreshAdmin } from './adminData';

export function CreateUser({ managerId }: { managerId: string }) {
  const client = useQueryClient();
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const username = String(fields.get('username')).trim();
    const displayName = String(fields.get('displayName')).trim();
    const password = String(fields.get('password'));
    setFeedback('');
    if (password !== fields.get('confirmation')) {
      setError('Las dos contraseñas no coinciden.');
      return;
    }
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      // Call directly: the initial password does not belong in the React Query mutation cache.
      const created = await trpcClient.admin.createUser.mutate({ username, password, ...(displayName && { displayName }) });
      form.reset();
      setFeedback(`Se ha dado de alta a ${created.displayName} con el usuario «${created.username}». Comunícale la contraseña inicial; podrá cambiarla desde su perfil.`);
      try { await refreshAdmin(client, managerId); }
      catch { setFeedback(previous => `${previous} No se pudo actualizar la lista de mánagers.`); }
    } catch (cause) {
      if (isUnauthorized(cause)) { form.reset(); leaveSession(); return; }
      const code = cause instanceof TRPCClientError ? cause.data?.code : undefined;
      setError(code === 'CONFLICT' ? 'Ya existe una cuenta con ese nombre de usuario. Elige otro.'
        : code === 'FORBIDDEN' ? 'No se ha autorizado la solicitud. Comprueba tu sesión de administración.'
          : code === 'BAD_REQUEST' ? 'Revisa los datos: el usuario no admite espacios.'
            : 'No se pudo confirmar el alta. Revisa la lista de mánagers antes de reintentar.');
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return <section className="ml-panel" aria-labelledby="create-user-title">
    <h2 id="create-user-title">Alta de mánager</h2>
    <p id="create-user-help" className="ml-muted">Crea una cuenta de mánager en esta liga con una contraseña inicial que podrá cambiar desde su perfil.</p>
    <form className="ml-admin-form" method="post" onSubmit={submit}>
      <label className="ml-field">Nombre de usuario
        <input name="username" required minLength={2} maxLength={64} pattern="[\p{L}\p{N}._\-]+" autoComplete="off"
          autoCapitalize="none" spellCheck={false} title="Letras, números, punto, guion o guion bajo, sin espacios." />
      </label>
      <label className="ml-field">Nombre visible (opcional)
        <input name="displayName" minLength={2} maxLength={64} autoComplete="off" />
      </label>
      <label className="ml-field">Contraseña inicial
        <input name="password" type="password" autoComplete="new-password" aria-describedby="create-user-help"
          required maxLength={MAX_PASSWORD_LENGTH} />
      </label>
      <label className="ml-field">Confirmar contraseña inicial
        <input name="confirmation" type="password" autoComplete="new-password" required maxLength={MAX_PASSWORD_LENGTH} />
      </label>
      {error && <p className="ml-error" role="alert">{error}</p>}
      <div><button className="ml-primary" type="submit" disabled={busy}>{busy ? 'Creando…' : 'Dar de alta'}</button></div>
    </form>
    <p role="status">{feedback}</p>
  </section>;
}

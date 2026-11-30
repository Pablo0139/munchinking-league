import { MAX_PASSWORD_LENGTH } from '@munchinking/shared';
import { TRPCClientError } from '@trpc/client';
import { useRef, useState, type FormEvent } from 'react';
import { isUnauthorized, leaveSession, leaveSessionAfterPasswordChange } from '../../lib/session';
import { trpcClient } from '../../lib/trpc';

export function ChangePasswordForm({ username }: { username: string }) {
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const currentPassword = String(fields.get('currentPassword'));
    const newPassword = String(fields.get('newPassword'));
    if (newPassword !== fields.get('confirmation')) {
      setError('Las dos contraseñas nuevas no coinciden.');
      return;
    }
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      // Call directly: neither secret belongs in the React Query mutation cache.
      await trpcClient.auth.changePassword.mutate({ currentPassword, newPassword });
      form.reset();
      leaveSessionAfterPasswordChange();
    } catch (cause) {
      if (isUnauthorized(cause)) { form.reset(); leaveSession(); return; }
      setError(cause instanceof TRPCClientError && cause.data?.code === 'FORBIDDEN'
        ? 'No se pudo verificar la contraseña actual.'
        : 'No se pudo confirmar el cambio. Si se ha cerrado tu sesión, prueba a entrar con la nueva contraseña.');
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return <form className="ml-panel" aria-labelledby="change-password-title" method="post" onSubmit={submit}>
    <h2 id="change-password-title">Cambiar contraseña</h2>
    <p id="password-help" className="ml-muted">Al guardar, se cerrarán todas tus sesiones, incluida esta.</p>
    <input type="text" name="username" value={username} autoComplete="username" readOnly hidden />
    <label className="ml-field">Contraseña actual
      <input name="currentPassword" type="password" autoComplete="current-password" required maxLength={MAX_PASSWORD_LENGTH} />
    </label>
    <label className="ml-field">Nueva contraseña
      <input name="newPassword" type="password" autoComplete="new-password" aria-describedby="password-help"
        required maxLength={MAX_PASSWORD_LENGTH} />
    </label>
    <label className="ml-field">Confirmar nueva contraseña
      <input name="confirmation" type="password" autoComplete="new-password" required maxLength={MAX_PASSWORD_LENGTH} />
    </label>
    {error && <p className="ml-error" role="alert">{error}</p>}
    <div><button className="ml-primary" type="submit" disabled={busy}>{busy ? 'Guardando…' : 'Guardar contraseña'}</button></div>
  </form>;
}
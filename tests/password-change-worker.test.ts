import { describe, expect, it } from 'vitest';
import { useTestWorker } from './worker-fixture';

describe('auth.changePassword', () => {
  const { login, ok, rpc } = useTestWorker();
  const currentPassword = 'munchinking-dev-2026'; // Public development seed of the ephemeral worker.
  const newPassword = 'fixture replacement phrase';
  const change = (cookie: string, input: object) => rpc('auth.changePassword', 'POST', cookie, input);
  const signIn = (username: string, password: string) => rpc('auth.login', 'POST', '', { username, password });
  const me = (cookie: string) => ok('auth.me', 'GET', cookie);

  it('requires an authenticated session', async () => {
    const { response } = await change('', { currentPassword, newPassword });
    expect(response.status).toBe(401);
  });

  it('rejects a wrong current password verbatim without signing the caller out', async () => {
    const cookie = await login('manu');
    const { response } = await change(cookie, { currentPassword: ` ${currentPassword} `, newPassword });
    expect(response.status).toBe(403);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect((await me(cookie)).user.username).toBe('manu');
    expect((await signIn('manu', newPassword)).response.status).toBe(401);
  });

  it('requires both fields and rejects empty and too long replacements', async () => {
    const cookie = await login('locos');
    for (const [label, input] of [
      ['missing newPassword', { currentPassword }],
      ['missing currentPassword', { newPassword }],
      ['null newPassword', { currentPassword, newPassword: null }],
      ['empty', { currentPassword, newPassword: '' }],
      ['129 characters', { currentPassword, newPassword: 'a'.repeat(129) }]
    ] as const) {
      expect((await change(cookie, input)).response.status, label).toBe(400);
    }
    expect((await me(cookie)).user.username).toBe('locos');
  });

  it('accepts a one-character password and keeping the same one', async () => {
    const cookie = await login('locos');
    expect((await change(cookie, { currentPassword, newPassword: '1' })).response.status).toBe(200);
    const short = await signIn('locos', '1');
    expect(short.response.status).toBe(200);
    const again = short.response.headers.get('set-cookie')?.split(';')[0] ?? '';
    expect((await change(again, { currentPassword: '1', newPassword: '1' })).response.status).toBe(200);
    expect((await signIn('locos', '1')).response.status).toBe(200);
  });

  it('rejects account selectors and client-side confirmation instead of ignoring them', async () => {
    const actor = await login('paniagua');
    const other = await login('cereales');
    const { user } = await me(other);
    for (const extra of [{ userId: user.id }, { accountId: user.id }, { confirmPassword: newPassword }]) {
      expect((await change(actor, { currentPassword, newPassword, ...extra })).response.status,
        Object.keys(extra)[0]).toBe(400);
    }
    expect((await me(actor)).user.username).toBe('paniagua');
    expect((await me(other)).user.id).toBe(user.id);
  });

  it('accepts outer spaces verbatim and revokes only the actor’s sessions', async () => {
    const first = await login('zacarias');
    const second = await login('zacarias');
    const other = await login('contratodo');
    expect(first).not.toBe(second);
    expect((await me(second)).user.username).toBe('zacarias');

    const spaced = ` ${'x'.repeat(13)} `;
    const { response, body } = await change(first, { currentPassword, newPassword: spaced });
    expect(response.status).toBe(200);
    expect(body.result.data).toStrictEqual({ success: true });
    const cookie = response.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(/^munchinking_session=/);
    expect(cookie).toMatch(/;\s*Path=\/(?:;|$)/i);
    const maxAge = /;\s*Max-Age=(-?\d+)(?:;|$)/i.exec(cookie);
    if (maxAge) expect(Number(maxAge[1])).toBeLessThanOrEqual(0);
    else expect(Date.parse(/;\s*Expires=([^;]+)/i.exec(cookie)?.[1] ?? '')).toBeLessThan(Date.now());

    for (const stale of [first, second]) {
      expect((await rpc('auth.me', 'GET', stale)).response.status).toBe(401);
    }
    expect((await me(other)).user.username).toBe('contratodo');
    for (const rejected of [currentPassword, spaced.trimStart(), spaced.trimEnd()]) {
      expect((await signIn('zacarias', rejected)).response.status).toBe(401);
    }
    const fresh = await signIn('zacarias', spaced);
    expect(fresh.response.status).toBe(200);
    expect((await me(fresh.response.headers.get('set-cookie')?.split(';')[0] ?? '')).user.username).toBe('zacarias');
  });

  it('accepts the inclusive 128-character upper bound', async () => {
    const cookie = await login('martesloco');
    const longest = 'a'.repeat(128);
    expect((await change(cookie, { currentPassword, newPassword: longest })).response.status).toBe(200);
    expect((await signIn('martesloco', longest)).response.status).toBe(200);
  });

  it('commits just one of two concurrent changes using the same current password', async () => {
    const candidates = ['fixture candidate alpha', 'fixture candidate bravo'];
    const cookies = await Promise.all(candidates.map(() => login('goldito')));
    const attempts = await Promise.all(cookies.map((cookie, index) =>
      change(cookie, { currentPassword, newPassword: candidates[index] })));
    const statuses = attempts.map(({ response }) => response.status);
    expect(statuses.filter(status => status === 200)).toHaveLength(1);
    const winner = statuses.indexOf(200);
    const loser = 1 - winner;
    expect(statuses[loser]).toBeGreaterThanOrEqual(400);
    expect(statuses[loser]).toBeLessThan(500);
    expect((await signIn('goldito', candidates[loser]!)).response.status).toBe(401);
    expect((await signIn('goldito', candidates[winner]!)).response.status).toBe(200);
  });
});
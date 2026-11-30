import { describe, expect, it } from 'vitest';
import { useTestWorker } from './worker-fixture';

describe('admin.createUser', () => {
  const { database, login, ok, rpc } = useTestWorker();
  const password = 'fixture initial phrase';
  const create = (cookie: string, input: object) => rpc('admin.createUser', 'POST', cookie, input);
  const signIn = (username: string, secret: string) => rpc('auth.login', 'POST', '', { username, password: secret });
  const accounts = async () => (await database()).prepare('SELECT COUNT(*) AS n FROM user').first<number>('n');

  it('requires an administrator session', async () => {
    const before = await accounts();
    expect((await create('', { username: 'anonimo', password })).response.status).toBe(401);
    expect((await create(await login('manu'), { username: 'intruso', password })).response.status).toBe(403);
    expect(await accounts()).toBe(before);
  });

  it('creates an active manager in the admin league who can sign in with the initial password', async () => {
    const admin = await login('admin', 'ADMIN');
    const created = await ok('admin.createUser', 'POST', admin, { username: ' NuevoFichaje ', displayName: ' Nuevo Fichaje ', password });
    expect(created).toMatchObject({ username: 'nuevofichaje', displayName: 'Nuevo Fichaje' });

    const { managers } = await ok('admin.roster', 'GET', admin);
    expect(managers).toContainEqual({ id: created.managerId, displayName: 'Nuevo Fichaje', isActive: true, handCount: 0 });

    const session = await signIn('NUEVOFICHAJE', password);
    expect(session.response.status).toBe(200);
    expect(session.body.result.data.user).toMatchObject({ id: created.userId, username: 'nuevofichaje', role: 'MANAGER' });
    const me = await ok('auth.me', 'GET', session.response.headers.get('set-cookie')?.split(';')[0] ?? '');
    expect(me.manager.leagueId).toBe((await ok('auth.me', 'GET', admin)).manager.leagueId);

    const row = await (await database()).prepare('SELECT password_hash AS hash FROM user WHERE id = ?').bind(created.userId).first<string>('hash');
    expect(row).toMatch(/^pbkdf2_sha256\$100000\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
    expect(row).not.toContain(password);
  });

  it('uses the username as display name when none is given and accepts any short password', async () => {
    const admin = await login('admin', 'ADMIN');
    expect(await ok('admin.createUser', 'POST', admin, { username: 'sin.nombre', password: 'a' }))
      .toMatchObject({ username: 'sin.nombre', displayName: 'sin.nombre' });
    expect((await signIn('sin.nombre', 'a')).response.status).toBe(200);
  });

  it('rejects invalid input, roles and extra fields without writing', async () => {
    const admin = await login('admin', 'ADMIN');
    const before = await accounts();
    for (const [label, input] of [
      ['missing password', { username: 'valido' }],
      ['empty password', { username: 'valido', password: '' }],
      ['129 characters', { username: 'valido', password: 'a'.repeat(129) }],
      ['short username', { username: 'a', password }],
      ['username with spaces', { username: 'dos palabras', password }],
      ['role escalation', { username: 'valido', password, role: 'ADMIN' }],
      ['foreign league', { username: 'valido', password, leagueId: crypto.randomUUID() }]
    ] as const) {
      expect((await create(admin, input)).response.status, label).toBe(400);
    }
    expect(await accounts()).toBe(before);
  });

  it('rejects duplicated usernames regardless of case and keeps the original credential', async () => {
    const admin = await login('admin', 'ADMIN');
    const before = await accounts();
    const { response } = await create(admin, { username: 'Zacarias', password });
    expect(response.status).toBe(409);
    expect(await accounts()).toBe(before);
    expect((await signIn('zacarias', password)).response.status).toBe(401);
    expect((await signIn('zacarias', 'munchinking-dev-2026')).response.status).toBe(200);
  });

  it('creates just one account for concurrent requests with the same username', async () => {
    const admin = await login('admin', 'ADMIN');
    const attempts = await Promise.all([0, 1].map(() => create(admin, { username: 'carrera', password })));
    expect(attempts.map(({ response }) => response.status).sort()).toEqual([200, 409]);
    const db = await database();
    expect(await db.prepare(`SELECT COUNT(*) AS n FROM user u JOIN manager m ON m.user_id = u.id WHERE u.username = 'carrera'`).first<number>('n')).toBe(1);
    expect(await db.prepare('SELECT COUNT(*) AS n FROM user u LEFT JOIN manager m ON m.user_id = u.id WHERE m.id IS NULL').first<number>('n')).toBe(0);
  });
});

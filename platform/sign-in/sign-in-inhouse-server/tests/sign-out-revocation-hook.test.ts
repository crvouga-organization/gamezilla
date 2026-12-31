import { expect, test } from 'bun:test';
import {
  handleSignOut,
  handleSignOutAll,
} from '@platform/sign-in-inhouse-server/auth-route-handlers';
import type {
  AuthAppCtx,
  SignOutEvent,
} from '@platform/sign-in-inhouse-server/create-auth-app-types';
import { IdpRepository } from '@platform/sign-in-inhouse-server/idp-repository';
import { createOauthProviders } from '@platform/sign-in-inhouse-server/registry';
import { hashAuthSecret } from '@platform/sign-in-inhouse-shared/token-hash';
import sql from '@platform/sql-shared/sql';
import { Hono } from 'hono';
import { emailLinkFixture, FABRICS } from './email-link-fixture';

test.each(FABRICS)(
  'sign-out resolves userId before deleting session, invokes onSignedOut, and leaves no leak (%s)',
  async (fabric) => {
    const events: SignOutEvent[] = [];
    const { db, deps, post, signIn } = await emailLinkFixture({
      fabric,
      onSignedOut: (event) => {
        events.push(event);
      },
    });
    try {
      const first = await signIn('dana@example.test');
      const second = await signIn('dana@example.test');
      const repo = new IdpRepository(
        db,
        deps.clock,
        deps.createId,
        deps.secret
      );

      const validRes = await post('sign-out', {}, 0, {
        authorization: `Bearer ${first.token}`,
      });
      const unknownRes = await post('sign-out', {}, 0, {
        authorization: 'Bearer does-not-exist',
      });
      const missingRes = await post('sign-out', {});

      const expired = await repo.createSession(first.user.id, 1);
      await db.run(
        sql`UPDATE idp_sessions SET expires_at = ${new Date(Date.UTC(2025, 0, 1)).toISOString()} WHERE token_hash = ${hashAuthSecret(deps.secret, expired.token)}`
      );
      const expiredRes = await post('sign-out', {}, 0, {
        authorization: `Bearer ${expired.token}`,
      });

      expect(validRes.status).toBe(200);
      expect(unknownRes.status).toBe(200);
      expect(missingRes.status).toBe(200);
      expect(expiredRes.status).toBe(200);
      expect(await validRes.json()).toEqual({ ok: true });
      expect(await unknownRes.json()).toEqual({ ok: true });
      expect(await missingRes.json()).toEqual({ ok: true });
      expect(await expiredRes.json()).toEqual({ ok: true });

      expect(events).toEqual([
        { scope: 'session', userId: first.user.id, token: first.token },
        { scope: 'session', userId: null, token: 'does-not-exist' },
        { scope: 'session', userId: first.user.id, token: expired.token },
      ]);
      expect(await repo.findSessionByToken(first.token)).toBeNull();
      expect(await repo.findSessionByToken(expired.token)).toBeNull();
      expect(await repo.findSessionByToken(second.token)).not.toBeNull();
    } finally {
      await db.disconnect();
    }
  }
);

test.each(FABRICS)(
  'sign-out-all resolves userId before deleting every session and invokes onSignedOut (%s)',
  async (fabric) => {
    const events: SignOutEvent[] = [];
    const { db, deps, post, signIn } = await emailLinkFixture({
      fabric,
      onSignedOut: (event) => {
        events.push(event);
      },
    });
    try {
      const first = await signIn('dana@example.test');
      const second = await signIn('dana@example.test');
      const repo = new IdpRepository(
        db,
        deps.clock,
        deps.createId,
        deps.secret
      );

      const missingRes = await post('sign-out-all', {});
      const unknownRes = await post('sign-out-all', {}, 0, {
        authorization: 'Bearer does-not-exist',
      });
      expect(missingRes.status).toBe(401);
      expect(unknownRes.status).toBe(401);
      expect(events).toEqual([]);

      const okRes = await post('sign-out-all', {}, 0, {
        authorization: `Bearer ${first.token}`,
      });
      expect(okRes.status).toBe(200);
      expect(await okRes.json()).toEqual({ ok: true });
      expect(events).toEqual([
        { scope: 'all', userId: first.user.id, token: first.token },
      ]);
      expect(await repo.findSessionByToken(first.token)).toBeNull();
      expect(await repo.findSessionByToken(second.token)).toBeNull();
    } finally {
      await db.disconnect();
    }
  }
);

test('handleSignOut and handleSignOutAll honor explicit per-call callbacks', async () => {
  const { db, deps, signIn } = await emailLinkFixture();
  try {
    const first = await signIn('dana@example.test');
    const second = await signIn('dana@example.test');
    const ctx: AuthAppCtx = {
      deps,
      oauth: createOauthProviders({
        config: deps.providers,
        http: deps.http,
        clock: deps.clock,
      }),
    };
    const seen: SignOutEvent[] = [];
    const app = new Hono()
      .post('/auth/sign-out', (c) =>
        handleSignOut(c, ctx, (event) => {
          seen.push(event);
        })
      )
      .post('/auth/sign-out-all', (c) =>
        handleSignOutAll(c, ctx, (event) => {
          seen.push(event);
        })
      );

    const one = await app.request('https://auth.example/auth/sign-out', {
      method: 'POST',
      headers: { authorization: `bearer ${first.token}` },
    });
    expect(one.status).toBe(200);
    expect(await one.json()).toEqual({ ok: true });

    const all = await app.request('https://auth.example/auth/sign-out-all', {
      method: 'POST',
      headers: { authorization: `Bearer ${second.token}` },
    });
    expect(all.status).toBe(200);
    expect(await all.json()).toEqual({ ok: true });

    expect(seen).toEqual([
      { scope: 'session', userId: first.user.id, token: first.token },
      { scope: 'all', userId: second.user.id, token: second.token },
    ]);
  } finally {
    await db.disconnect();
  }
});

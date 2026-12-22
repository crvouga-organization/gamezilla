import {
  AUTH_PENDING_LINK_TTL_MS,
  AUTH_SESSION_TTL_MS,
} from '@pkgs/auth-inhouse-shared-ts/auth-constants';
import { pendingTargetOf } from '@pkgs/auth-root-harness-ts/checks';
import type { SeenIdentity } from '@pkgs/auth-root-harness-ts/model';
import type { ActorState, AuthSurface } from '@pkgs/auth-root-harness-ts/types';
import {
  isOauthProviderId,
  isSignInMethodId,
} from '@pkgs/auth-root-shared-ts/sign-in-method';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { Facts } from './sign-in-judge';
import type { Method, Snapshot } from './sign-in-record';
import { hashOf, methodsOf } from './sign-in-record';

type Adopting = AuthSurface & {
  readonly clients: ReadonlyMap<string, ActorState>;
  readonly facts: Facts;
};

export function adoptSignIns(
  { model, clients, facts }: Adopting,
  { held, open, atMs }: Snapshot
): void {
  for (const id of clients.keys()) {
    const token = held.get(id) ?? null;
    const userId = token === null ? undefined : open.get(token);
    if (token === null || userId === undefined) {
      model.sessions.delete(id);
      continue;
    }
    const startedAt = facts.startedAt.get(token) ?? atMs;
    model.sessions.set(id, {
      userId,
      token,
      expiresAtMs: startedAt + AUTH_SESSION_TTL_MS,
    });
  }
}

function seenAs(method: Method): SeenIdentity | null {
  const { key, provider, email, verified, hidden } = method;
  if (!isSignInMethodId(provider)) return null;
  return {
    provider,
    sub: key.slice(provider.length + 1),
    email,
    verified,
    isPrivate: hidden,
  };
}

function adoptMethods({ model }: Adopting, { methods, accounts }: Snapshot) {
  model.identities.clear();
  for (const method of methods.values()) {
    const seen = seenAs(method);
    if (seen !== null)
      model.identities.set(method.key, { ...seen, userId: method.account });
  }
  for (const account of accounts) model.users.add(account);
}

async function questionTokens({
  store,
  model,
}: Adopting): Promise<ReadonlyMap<string, string>> {
  const rows = await store.sql.query(
    sql<{ id: string; token_hash: string }>`
      SELECT id, token_hash FROM idp_pending_links`
  );
  const ids = new Map(rows.map((row) => [row.token_hash, row.id]));
  return new Map(
    [...model.pendings.keys()].flatMap((token) => {
      const id = ids.get(hashOf(token));
      return id === undefined ? [] : [[id, token] as const];
    })
  );
}

async function adoptMail(world: Adopting): Promise<void> {
  const { store, model } = world;
  const rows = await store.sql.query(
    sql<{
      token_hash: string;
      consumed_at: string | null;
      pending_link_id: string | null;
    }>`SELECT token_hash, consumed_at, pending_link_id FROM idp_email_links`
  );
  const stored = new Map(rows.map((row) => [row.token_hash, row]));
  const questions = await questionTokens(world);
  for (const { token, email, expiresAt } of store.inbox.all()) {
    const row = stored.get(hashOf(token));
    const known = model.emailLinks.get(token);
    const spent = row === undefined || row.consumed_at !== null;
    if (known !== undefined) known.spent = spent;
    else
      model.emailLinks.set(token, {
        email,
        expiresAtMs: expiresAt,
        pendingToken:
          row === undefined || row.pending_link_id === null
            ? null
            : (questions.get(row.pending_link_id) ?? 'forgotten'),
        spent,
      });
  }
  const attempts = await store.sql.query(
    sql<{
      id: string;
      window_started_at: string;
      attempts: unknown;
    }>`SELECT id, window_started_at, attempts FROM idp_email_link_attempts`
  );
  const counted = new Map(attempts.map((row) => [row.id, row]));
  for (const email of new Set([
    ...model.emailLinkRequests.keys(),
    ...store.inbox.all().map((mail) => mail.email),
  ])) {
    const row = counted.get(hashOf(`email-link-attempt:${email}`));
    if (row === undefined) model.emailLinkRequests.delete(email);
    else
      model.emailLinkRequests.set(email, {
        windowStartedAtMs: Date.parse(row.window_started_at),
        count: Number(row.attempts),
      });
  }
}

async function adoptQuestions(
  world: Adopting,
  snapshot: Snapshot
): Promise<void> {
  const { model, clients } = world;
  for (const token of [...model.pendings.keys()])
    if ((await pendingTargetOf(world, token)) === null)
      model.pendings.delete(token);
  for (const actor of clients.values()) {
    if (actor.last?.kind !== 'link_required') continue;
    const { token } = actor.last;
    const target = await pendingTargetOf(world, token);
    if (target === null) continue;
    const proofs = methodsOf(snapshot, target);
    actor.pendingLink = {
      token,
      providers: proofs
        .map(({ provider }) => provider)
        .filter(isOauthProviderId),
      emails: proofs.flatMap(({ email }) => (email === null ? [] : [email])),
    };
    if (!model.pendings.has(token)) await adoptQuestion(world, token, target);
  }
}

async function adoptQuestion(
  { store, model, session }: Adopting,
  token: string,
  targetUserId: string
): Promise<void> {
  const [row] = await store.sql.query(sql<{
    provider: string;
    provider_user_id: string;
    identity: unknown;
  }>`
    SELECT provider, provider_user_id, identity FROM idp_pending_links
    WHERE token_hash = ${hashOf(token)}
  `);
  if (row === undefined || !isSignInMethodId(row.provider)) return;
  const stored: unknown =
    typeof row.identity === 'string' ? JSON.parse(row.identity) : row.identity;
  const record: Readonly<Record<string, unknown>> =
    typeof stored === 'object' && stored !== null ? { ...stored } : {};
  const email = record['email'];
  model.pendings.set(token, {
    targetUserId,
    identity: {
      provider: row.provider,
      sub: row.provider_user_id,
      email: typeof email === 'string' ? email : null,
      verified: record['emailVerified'] === true,
      isPrivate: record['isPrivateEmail'] === true,
    },
    expiresAtMs: session.ports.clock.now() + AUTH_PENDING_LINK_TTL_MS,
  });
}

export async function adoptAll(
  world: Adopting,
  snapshot: Snapshot
): Promise<void> {
  adoptMethods(world, snapshot);
  adoptSignIns(world, snapshot);
  await adoptQuestions(world, snapshot);
  await adoptMail(world);
}

import type { SeenIdentity } from '@platform/sign-in-inhouse-harness/model';
import { AUTH_SYSTEM_SECRET } from '@platform/sign-in-inhouse-harness/relying-party';
import type {
  ActorState,
  AuthSurface,
} from '@platform/sign-in-inhouse-harness/types';
import { recoveryCodeHash } from '@platform/sign-in-inhouse-server/passkey-repository';
import {
  AUTH_PENDING_LINK_TTL_MS,
  AUTH_SESSION_TTL_MS,
} from '@platform/sign-in-inhouse-shared/auth-constants';
import {
  isOauthProviderId,
  isSignInMethodId,
} from '@platform/sign-in-shared/sign-in-method';
import sql from '@platform/sql-shared/sql';
import type { Method, Snapshot } from './sign-in-record';
import { hashOf, methodsOf } from './sign-in-record';
import type { Facts } from './sign-in-turn';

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

type Question = {
  readonly id: string;
  readonly token_hash: string;
  readonly target_user_id: string;
  readonly provider: string;
  readonly provider_user_id: string;
  readonly identity: unknown;
};

async function questionsKept({
  store,
  model,
  clients,
  facts,
}: Adopting): Promise<ReadonlyMap<string, Question>> {
  const rows = await store.sql.query(sql<Question>`
    SELECT id, token_hash, target_user_id, provider, provider_user_id, identity
    FROM idp_pending_links
  `);
  const kept = new Map(rows.map((row) => [row.token_hash, row]));
  const everAsked = new Set([
    ...model.pendings.keys(),
    ...facts.askedAt.keys(),
    ...[...clients.values()].flatMap(({ last }) =>
      last?.kind === 'link_required' ? [last.token] : []
    ),
  ]);
  return new Map(
    [...everAsked].flatMap((token) => {
      const question = kept.get(hashOf(token));
      return question === undefined ? [] : [[token, question] as const];
    })
  );
}

async function adoptMail(
  { store, model }: Adopting,
  kept: ReadonlyMap<string, Question>
): Promise<void> {
  const rows = await store.sql.query(
    sql<{
      token_hash: string;
      consumed_at: string | null;
      pending_link_id: string | null;
    }>`SELECT token_hash, consumed_at, pending_link_id FROM idp_email_links`
  );
  const stored = new Map(rows.map((row) => [row.token_hash, row]));
  const questions = new Map([...kept].map(([token, { id }]) => [id, token]));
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

function newcomer({
  provider,
  provider_user_id: sub,
  identity,
}: Question): SeenIdentity | null {
  if (!isSignInMethodId(provider)) return null;
  const stored: unknown =
    typeof identity === 'string' ? JSON.parse(identity) : identity;
  const record: Readonly<Record<string, unknown>> =
    typeof stored === 'object' && stored !== null ? { ...stored } : {};
  const email = record['email'];
  return {
    provider,
    sub,
    email: typeof email === 'string' ? email : null,
    verified: record['emailVerified'] === true,
    isPrivate: record['isPrivateEmail'] === true,
  };
}

function adoptQuestions(
  { model, clients, facts }: Adopting,
  snapshot: Snapshot,
  kept: ReadonlyMap<string, Question>
): void {
  for (const token of [...model.pendings.keys()])
    if (!kept.has(token)) model.pendings.delete(token);
  for (const [token, question] of kept) {
    const identity = newcomer(question);
    if (identity === null || model.pendings.has(token)) continue;
    const askedAt = facts.askedAt.get(token) ?? snapshot.atMs;
    model.pendings.set(token, {
      targetUserId: question.target_user_id,
      identity,
      expiresAtMs: askedAt + AUTH_PENDING_LINK_TTL_MS,
    });
  }
  for (const actor of clients.values()) {
    if (actor.last?.kind !== 'link_required') continue;
    const { token } = actor.last;
    const question = kept.get(token);
    if (question === undefined) continue;
    const proofs = methodsOf(snapshot, question.target_user_id);
    actor.pendingLink = {
      token,
      providers: proofs
        .map(({ provider }) => provider)
        .filter(isOauthProviderId),
      emails: proofs.flatMap(({ email }) => (email === null ? [] : [email])),
    };
  }
}

async function adoptCodes({ store, model, facts }: Adopting): Promise<void> {
  const rows = await store.sql.query(
    sql<{
      user_id: string;
      recovery_code_hash: string;
    }>`SELECT user_id, recovery_code_hash FROM idp_passkeys`
  );
  const owners = new Map(
    rows.map((row) => [row.recovery_code_hash, row.user_id])
  );
  model.recoveryCodes.clear();
  for (const code of facts.codes.keys()) {
    const hash = recoveryCodeHash(AUTH_SYSTEM_SECRET, code.replaceAll('-', ''));
    const owner = owners.get(hash);
    if (owner !== undefined) model.recoveryCodes.set(owner, code);
  }
}

export async function adoptAll(
  world: Adopting,
  snapshot: Snapshot
): Promise<void> {
  adoptMethods(world, snapshot);
  adoptSignIns(world, snapshot);
  const kept = await questionsKept(world);
  adoptQuestions(world, snapshot, kept);
  await adoptMail(world, kept);
  await adoptCodes(world);
}

import type { Decision } from '@platform/policy-shared/decision';
import {
  decideLimit,
  decideQuota,
  quotaWindowOf,
} from '@platform/policy-shared/decision';
import type { PolicyVersion } from '@platform/policy-shared/policy';
import { policyAt } from '@platform/policy-shared/policy';
import { resolveSubject } from '@platform/policy-shared/resolve';
import type { Subject } from '@platform/policy-shared/subject';
import sql from '@platform/sql-shared/sql';
import type {
  MutationDb,
  MutationEnv,
} from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { isGuestUser } from '@product/auth-shared/anon-user-service';
import { unitsSince } from './ledger-time';
import type { AppLimit, AppPolicyKey } from './permission-catalog';
import { ACTION, LIMIT } from './permission-catalog';
import { MATCHED_GAMES_LEFT_SHOWN_AT } from './permission-policy';
import type { AccessIdentity, AccessReader } from './read-access';
import { readAccess } from './read-access';

type BegunGame = {
  created_at: unknown;
  outcome: string;
  white_id: string;
  black_id: string;
  red_id: string | null;
  blue_id: string | null;
  stand_ins: string | null;
};

export function begunGamesSql(ownerId: string, dayStartIso?: string) {
  if (dayStartIso !== undefined) {
    return sql<BegunGame>`SELECT created_at, outcome, white_id, black_id, red_id, blue_id, stand_ins FROM chess_multiplayer_games
      WHERE (white_id = ${ownerId} OR black_id = ${ownerId} OR red_id = ${ownerId} OR blue_id = ${ownerId})
        AND outcome <> ${'aborted'} AND deleted_at IS NULL
        AND created_at >= ${dayStartIso}`;
  }
  return sql<BegunGame>`SELECT created_at, outcome, white_id, black_id, red_id, blue_id, stand_ins FROM chess_multiplayer_games
    WHERE (white_id = ${ownerId} OR black_id = ${ownerId} OR red_id = ${ownerId} OR blue_id = ${ownerId})
      AND outcome <> ${'aborted'} AND deleted_at IS NULL`;
}

export type StartsSince = (sinceMs: number) => Promise<readonly unknown[]>;

function countedSince(
  policy: PolicyVersion<AppPolicyKey, AppLimit>,
  subject: Subject,
  nowMs: number
): number {
  const window = quotaWindowOf(policy, subject, ACTION.matchedGameStart, {
    nowMs,
  });
  return window === undefined ? nowMs : window.startMs;
}

type AllowanceUsage = {
  readonly startedAt: readonly unknown[];
  readonly nowMs: number;
};

export function decideMatchedGameAllowance(
  policy: PolicyVersion<AppPolicyKey, AppLimit>,
  subject: Subject,
  args: AllowanceUsage & {
    readonly amount?: number;
  }
): Decision {
  const quota = ACTION.matchedGameStart;
  const window = quotaWindowOf(policy, subject, quota, { nowMs: args.nowMs });
  const used =
    window === undefined
      ? 0
      : unitsSince(
          args.startedAt.map((at) => ({ amount: 1, consumed_at: at })),
          window.startMs
        );
  const amount = args.amount ?? 1;
  return decideQuota(policy, subject, quota, {
    used,
    nowMs: args.nowMs,
    amount,
  });
}

export type MatchedGamesLeft = {
  readonly left: number;
  readonly unlock: Decision;
};

export function matchedGamesLeftShown(
  policy: PolicyVersion<AppPolicyKey, AppLimit>,
  subject: Subject,
  args: AllowanceUsage
): MatchedGamesLeft | null {
  const now = decideMatchedGameAllowance(policy, subject, {
    ...args,
    amount: 0,
  });
  const left = now.remaining;
  if (left === undefined || left === 0 || left > MATCHED_GAMES_LEFT_SHOWN_AT)
    return null;
  return {
    left,
    unlock: decideMatchedGameAllowance(policy, subject, {
      ...args,
      amount: left + 1,
    }),
  };
}

async function allowanceOf(
  tx: AccessReader,
  identity: AccessIdentity,
  at: {
    readonly startsSince: StartsSince;
    readonly nowMs: number;
    readonly clientAtMs: number;
  }
): Promise<Decision> {
  const access = await readAccess(tx, identity, at.nowMs);
  const policy = policyAt(access.policy, at.clientAtMs);
  const subject = resolveSubject(policy, access.facts, []);
  const startedAt = await at.startsSince(
    countedSince(policy, subject, at.nowMs)
  );
  return decideMatchedGameAllowance(policy, subject, {
    startedAt,
    nowMs: at.nowMs,
  });
}

export async function requireMatchedGameAllowanceInMutation(
  ctx: { readonly tx: MutationDb; readonly env: MutationEnv },
  startsSince: StartsSince
): Promise<void> {
  const nowMs = (ctx.env.serverNow ?? ctx.env.now)().getTime();
  const decision = await allowanceOf(ctx.tx, ctx.env, {
    startsSince,
    nowMs,
    clientAtMs: Math.min(ctx.env.now().getTime(), nowMs),
  });
  if (decision.allowed) return;
  throw new MutationError(
    decision.reason ?? 'quota_exhausted',
    `Quota ${ACTION.matchedGameStart} denied.`,
    { decision }
  );
}

export async function otherPersonHasMatchedGameLeft(
  tx: MutationDb,
  person: {
    readonly id: string;
    readonly startsSince: StartsSince;
    readonly nowMs: number;
  }
): Promise<boolean> {
  const guest = (await isGuestUser(tx, person.id)) === true;
  const identity: AccessIdentity = {
    actorId: person.id,
    accountId: guest ? null : person.id,
    isAnon: guest,
  };
  return (
    await allowanceOf(tx, identity, {
      startsSince: person.startsSince,
      nowMs: person.nowMs,
      clientAtMs: person.nowMs,
    })
  ).allowed;
}

export async function requireMatchedGameLimitsInMutation(
  ctx: { readonly tx: MutationDb; readonly env: MutationEnv },
  heldSince: (sinceMs: number) => Promise<{
    readonly unfinished: number;
    readonly startedAt: readonly unknown[];
  }>
): Promise<void> {
  const nowMs = (ctx.env.serverNow ?? ctx.env.now)().getTime();
  const access = await readAccess(ctx.tx, ctx.env, nowMs);
  const policy = policyAt(
    access.policy,
    Math.min(ctx.env.now().getTime(), nowMs)
  );
  const subject = resolveSubject(policy, access.facts, []);
  const held = await heldSince(countedSince(policy, subject, nowMs));
  const limit = decideLimit(
    policy,
    subject,
    LIMIT.unfinishedMultiplayerGames,
    held.unfinished
  );
  const decision = limit.allowed
    ? decideMatchedGameAllowance(policy, subject, {
        startedAt: held.startedAt,
        nowMs,
      })
    : limit;
  if (decision.allowed) return;
  throw new MutationError(
    decision.reason ?? 'not_granted',
    limit.allowed
      ? `Quota ${ACTION.matchedGameStart} denied.`
      : `Limit reached: ${LIMIT.unfinishedMultiplayerGames}`,
    { decision }
  );
}

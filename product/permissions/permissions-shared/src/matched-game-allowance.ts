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
import type { AppAuth } from '@product/auth-shared/auth-context';
import { decideForActor } from './decide-for-actor';
import { sqlWindowStartIso, unitsSince } from './ledger-time';
import type { AppLimit, AppPolicyKey } from './permission-catalog';
import { ACTION, LIMIT, PERMISSION } from './permission-catalog';
import { MATCHED_GAMES_LEFT_SHOWN_AT } from './permission-policy';
import type { AccessIdentity, AccessReader } from './read-access';
import { readAccess } from './read-access';

export const MATCH_REWARD = 'game.matched.reward';

export async function eligibleRewardOwner(
  db: AccessReader,
  actor: AppAuth | null,
  nowMs: number
) {
  if (!actor || actor.synthetic || actor.isAnon || !actor.accountId)
    return null;
  const decision = await decideForActor(db, {
    identity: { ...actor, actorId: actor.myId },
    key: PERMISSION.matchedGameReward,
    nowMs,
    clientAtMs: nowMs,
  });
  return decision.allowed ? actor.myId : null;
}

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

export function rewardRows(ownerId: string, dayStartIso?: string) {
  if (dayStartIso !== undefined) {
    return sql<{ amount: number; consumed_at: string }>`
      SELECT amount, consumed_at FROM permissions_quota_ledger
      WHERE owner_id = ${ownerId} AND quota = ${MATCH_REWARD}
        AND deleted_at IS NULL AND consumed_at >= ${dayStartIso}
    `;
  }
  return sql<{ amount: number; consumed_at: string }>`
    SELECT amount, consumed_at FROM permissions_quota_ledger
    WHERE owner_id = ${ownerId} AND quota = ${MATCH_REWARD} AND deleted_at IS NULL
  `;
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
  readonly rewards?: readonly {
    readonly amount: unknown;
    readonly consumed_at: unknown;
  }[];
};

function isValidCount(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

function decideWithEarnedBonus(
  policy: PolicyVersion<AppPolicyKey, AppLimit>,
  subject: Subject,
  args: {
    readonly used: number;
    readonly earned: number;
    readonly nowMs: number;
    readonly amount: number;
  }
): Decision {
  const quota = ACTION.matchedGameStart;
  if (
    !isValidCount(args.used) ||
    !isValidCount(args.earned) ||
    !isValidCount(args.amount)
  ) {
    return decideQuota(policy, subject, quota, {
      used: Number.NaN,
      nowMs: args.nowMs,
      amount: args.amount,
    });
  }
  const probe = decideQuota(policy, subject, quota, {
    used: 0,
    nowMs: args.nowMs,
    amount: 0,
  });
  if (!probe.allowed || probe.limit === undefined) return probe;
  const effectiveLimit = probe.limit + args.earned;
  const allowed = args.used + args.amount <= effectiveLimit;
  const remaining = Math.max(
    0,
    effectiveLimit - args.used - (allowed ? args.amount : 0)
  );
  if (allowed) {
    return { ...probe, allowed: true, remaining, limit: effectiveLimit };
  }
  const denied = decideQuota(policy, subject, quota, {
    used: probe.limit,
    nowMs: args.nowMs,
    amount: 1,
  });
  return { ...denied, remaining, limit: effectiveLimit };
}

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
  const earned =
    window !== undefined && subject.facts?.['auth'] === 'verified'
      ? unitsSince(args.rewards ?? [], window.startMs)
      : 0;
  const amount = args.amount ?? 1;
  if (earned !== 0) {
    return decideWithEarnedBonus(policy, subject, {
      used,
      earned,
      nowMs: args.nowMs,
      amount,
    });
  }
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

async function rewardsFor(
  db: AccessReader,
  args: {
    readonly owner: string;
    readonly policy: PolicyVersion<AppPolicyKey, AppLimit>;
    readonly subject: Subject;
    readonly starts: readonly unknown[];
    readonly nowMs: number;
  }
) {
  if (args.subject.facts?.['auth'] !== 'verified') return [];
  const window = quotaWindowOf(
    args.policy,
    args.subject,
    ACTION.matchedGameStart,
    { nowMs: args.nowMs }
  );
  if (window === undefined) return [];
  const todayStarts = unitsSince(
    args.starts.map((at) => ({ amount: 1, consumed_at: at })),
    window.startMs
  );
  const base = decideQuota(args.policy, args.subject, ACTION.matchedGameStart, {
    used: todayStarts,
    nowMs: args.nowMs,
  });
  if (base.reason !== 'quota_exhausted') return [];
  const rows = await db.query(
    rewardRows(args.owner, sqlWindowStartIso(window.startMs))
  );
  return rows.map((row) => ({
    amount: row['amount'],
    consumed_at: row['consumed_at'],
  }));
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
    rewards: await rewardsFor(tx, {
      owner: identity.actorId,
      policy,
      subject,
      starts: startedAt,
      nowMs: at.nowMs,
    }),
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
        rewards: await rewardsFor(ctx.tx, {
          owner: ctx.env.actorId,
          policy,
          subject,
          starts: held.startedAt,
          nowMs,
        }),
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

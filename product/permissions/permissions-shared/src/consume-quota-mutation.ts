import type { Decision } from '@platform/policy-shared/decision';
import {
  getRequestReadScope,
  type RequestReadScope,
} from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import {
  defineMutation,
  rememberRead,
} from '@platform/sync-engine-shared/define-mutation';
import type {
  MutationDb,
  MutationReadAheadAuth,
} from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { finishWriteWave } from '@platform/sync-engine-shared/predicted-write';
import * as z from 'zod';
import { evaluateQuota, readQuotaLedgerRows } from './evaluate-quota';
import {
  ledgerTimeMs,
  sqlWindowStartIso,
  USED_ALLOWANCE_KEPT_MS,
} from './ledger-time';
import { ACTION, LEDGER_QUOTA_ACTIONS } from './permission-catalog';
import type { AccessIdentity } from './read-access';

const MAX_KEY_LENGTH = 200;

export const consumeQuotaArgs = z.object({
  id: z.string().min(1).max(MAX_KEY_LENGTH),
  quota: z.enum(LEDGER_QUOTA_ACTIONS),
  idempotencyKey: z.string().min(1).max(MAX_KEY_LENGTH),
  amount: z.number().int().min(1).max(100).default(1),
});

export type ConsumeQuotaArgs = z.output<typeof consumeQuotaArgs>;

const REUSED_KEY = {
  code: 'idempotency_conflict',
  message: 'Quota key does not match an active charge.',
} as const;

export const REUSED_CHARGE_IDS = {
  permissions_quota_ledger_pkey: REUSED_KEY,
} as const;

type KeyRow = {
  readonly quota: string;
  readonly amount: number;
  readonly deleted_at: string | null;
};

export type QuotaDenialMeta = { readonly decision: Decision };

type RecordedCharge = {
  readonly quota: string;
  readonly amount: number;
};

const consumedInRequestScope = new WeakMap<
  RequestReadScope,
  Map<string, RecordedCharge>
>();

function chargeKey(ownerId: string, idempotencyKey: string): string {
  return `${ownerId}\0${idempotencyKey}`;
}

function readRecordedCharge(
  tx: MutationDb,
  ownerId: string,
  idempotencyKey: string
): RecordedCharge | undefined {
  const scope = getRequestReadScope(tx);
  if (scope === undefined) return undefined;
  return consumedInRequestScope
    .get(scope)
    ?.get(chargeKey(ownerId, idempotencyKey));
}

function recordAppliedCharge(
  tx: MutationDb,
  ownerId: string,
  args: ConsumeQuotaArgs
): void {
  const scope = getRequestReadScope(tx);
  if (scope === undefined) return;
  let charges = consumedInRequestScope.get(scope);
  if (charges === undefined) {
    charges = new Map();
    consumedInRequestScope.set(scope, charges);
  }
  charges.set(chargeKey(ownerId, args.idempotencyKey), {
    quota: args.quota,
    amount: args.amount,
  });
}

function isKeyRows(value: unknown): value is KeyRow[] {
  return Array.isArray(value);
}

function readKeyRows(
  tx: MutationDb,
  ownerId: string,
  idempotencyKey: string
): Promise<KeyRow[]> {
  return rememberRead(
    tx,
    `permissions-quota-key:${ownerId}:${idempotencyKey}`,
    () =>
      tx.query<KeyRow>(sql<KeyRow>`
        SELECT quota, amount, deleted_at FROM permissions_quota_ledger
        WHERE owner_id = ${ownerId} AND idempotency_key = ${idempotencyKey}
      `),
    isKeyRows
  );
}

function checkKeyRows(
  rows: readonly KeyRow[],
  args: ConsumeQuotaArgs
): boolean {
  if (rows.length === 0) return false;
  const prior = rows[0];
  if (
    rows.length !== 1 ||
    !prior ||
    prior.deleted_at !== null ||
    prior.quota !== args.quota ||
    prior.amount !== args.amount
  ) {
    throw new MutationError(REUSED_KEY.code, REUSED_KEY.message);
  }
  return true;
}

export type ConsumeClock = {
  readonly nowMs: number;
  readonly clientAtMs: number;
};

export type PreparedConsume = {
  readonly ownerId: string;
  readonly args: ConsumeQuotaArgs;
  readonly chargedAtMs: number;
  readonly policyVersion: string;
};

const OFFLINE_QUOTAS: ReadonlySet<string> = new Set([
  ACTION.puzzleRatedSolve,
  ACTION.puzzleHintUse,
  ACTION.puzzlePlayStart,
]);

const DAY_MS = 86_400_000;

async function chargeTime(
  tx: MutationDb,
  ownerId: string,
  quota: string,
  clock: ConsumeClock
): Promise<number> {
  const todayMs = Math.floor(clock.nowMs / DAY_MS) * DAY_MS;
  const isForgotten = clock.clientAtMs <= clock.nowMs - USED_ALLOWANCE_KEPT_MS;
  if (
    clock.clientAtMs >= todayMs ||
    isForgotten ||
    !OFFLINE_QUOTAS.has(quota)
  ) {
    return clock.nowMs;
  }
  const rows = await readQuotaLedgerRows(tx, { ownerId, quota });
  const atMs = rows.reduce(
    (latest, row) => Math.max(latest, ledgerTimeMs(row.consumed_at)),
    clock.clientAtMs
  );
  return atMs < todayMs ? atMs : clock.nowMs;
}

export async function prepareConsume(
  tx: MutationDb,
  identity: AccessIdentity,
  args: ConsumeQuotaArgs,
  clock: ConsumeClock
): Promise<PreparedConsume | null> {
  const ownerId = identity.actorId;
  const recorded = readRecordedCharge(tx, ownerId, args.idempotencyKey);
  if (recorded !== undefined) {
    if (recorded.quota !== args.quota || recorded.amount !== args.amount) {
      throw new MutationError(REUSED_KEY.code, REUSED_KEY.message);
    }
    return null;
  }
  const chargedAtMs = await chargeTime(tx, ownerId, args.quota, clock);
  const [keyRows, decision] = await Promise.all([
    readKeyRows(tx, ownerId, args.idempotencyKey),
    evaluateQuota(tx, {
      identity,
      quota: args.quota,
      nowMs: clock.nowMs,
      clientAtMs: clock.clientAtMs,
      chargedAtMs,
      amount: args.amount,
    }),
  ]);
  if (checkKeyRows(keyRows, args)) return null;
  if (!decision.allowed) {
    const meta: QuotaDenialMeta = { decision };
    throw new MutationError(
      decision.reason ?? 'not_granted',
      `Quota ${args.quota} denied.`,
      meta
    );
  }
  return { ownerId, args, chargedAtMs, policyVersion: decision.policyVersion };
}

export function writeConsumeCharge(
  tx: MutationDb,
  prepared: PreparedConsume
): Promise<void> {
  const pending = tx.run(sql`
    INSERT INTO permissions_quota_ledger (
      id, owner_id, quota, idempotency_key, amount, consumed_at,
      policy_version
    )
    VALUES (
      ${prepared.args.id}, ${prepared.ownerId}, ${prepared.args.quota},
      ${prepared.args.idempotencyKey}, ${prepared.args.amount},
      ${new Date(prepared.chargedAtMs).toISOString()},
      ${prepared.policyVersion}
    )
  `);
  return pending.then(() => {
    recordAppliedCharge(tx, prepared.ownerId, prepared.args);
  });
}

export async function applyConsume(
  tx: MutationDb,
  identity: AccessIdentity,
  args: ConsumeQuotaArgs,
  clock: ConsumeClock
): Promise<void> {
  const prepared = await prepareConsume(tx, identity, args, clock);
  if (prepared === null) return;
  await writeConsumeCharge(tx, prepared);
}

function readConsumeQuotaAhead(
  tx: MutationDb,
  args: ConsumeQuotaArgs,
  auth?: MutationReadAheadAuth,
  serverNow?: () => number
): void {
  if (auth === undefined) return;
  void readKeyRows(tx, auth.actorId, args.idempotencyKey);
  if (serverNow === undefined) return;
  void readQuotaLedgerRows(tx, {
    windowStartIso: sqlWindowStartIso(
      Math.floor(serverNow() / DAY_MS) * DAY_MS
    ),
    ownerId: auth.actorId,
    quota: args.quota,
  });
}

const PUZZLE_CHARGE_SHARED_WITHIN_MS = 300_000;

export const consumeQuotaMutation = defineMutation({
  name: 'consumeQuota',
  concerns: 'owner',
  sealsAtWrite: true,
  sharedLater: {
    waitsMs: ({ quota }: ConsumeQuotaArgs) =>
      quota === ACTION.puzzleRatedSolve ? PUZZLE_CHARGE_SHARED_WITHIN_MS : 0,
  },
  args: consumeQuotaArgs,
  constraintErrors: REUSED_CHARGE_IDS,
  readAhead: readConsumeQuotaAhead,
  async run({ tx, env }, args) {
    const nowMs = (env.serverNow ?? env.now)().getTime();
    const prepared = await prepareConsume(tx, env, args, {
      nowMs,
      clientAtMs: Math.min(env.now().getTime(), nowMs),
    });
    if (prepared === null) return;
    await finishWriteWave(tx, writeConsumeCharge(tx, prepared));
  },
});

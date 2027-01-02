import { assert } from '@platform/assert-shared/singleton';
import { assertKeywordRecord } from '@platform/keyword-shared/keyword';
import type { SearchRequest } from '@platform/matchmaking-shared/identity';
import { searchIdFor } from '@platform/matchmaking-shared/identity';
import {
  assertWireFormulasInput,
  resolveJoinAttrs,
} from '@platform/matchmaking-shared/join-helpers';
import type {
  JoinInputRaw,
  UpdateFormulasInputRaw,
} from '@platform/matchmaking-shared/matchmaking';
import type { MatchmakingSchema } from '@platform/matchmaking-shared/schema';
import type {
  JoinResult,
  LeaveResult,
  UpdateFormulasResult,
} from '@platform/matchmaking-shared/types';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import {
  partitionSignatureFor,
  primaryBucket,
  primaryRating,
} from './matching';
import {
  hasPostgresRowLocking,
  lockPartitionAndOwnerRowForBegin,
  type OwnerLockGuard,
} from './owner-lock';
import {
  lockOwner,
  lockOwnerWithWaiting,
  type OwnerWithWaitingRow,
} from './owner-repository';
import { lockPartitionForBegin } from './partition-lock';
import {
  isJoinResult,
  isLeaveResult,
  isUpdateFormulasResult,
  readReceipt,
  writeReceipt,
} from './receipts';
import { queueInsertSearchWrites } from './search-insert';
import { activePartitionId } from './tables';

export type SearchPorts = {
  readonly now: () => number;
  readonly schema: MatchmakingSchema;
  readonly authorizeBegin?: () => Promise<void>;
  readonly beginGuard?: OwnerLockGuard | undefined;
};

export type BeginOptions = {
  readonly deferWrites?: (writes: readonly Promise<unknown>[]) => void;
};

function readCount(value: string | null | undefined): number | undefined {
  if (value === null || value === undefined) return undefined;
  const count = Number(value);
  return Number.isSafeInteger(count) && count >= 0 ? count : 0;
}

export class SearchCommands {
  constructor(
    private readonly tx: SqlTx,
    private readonly ports: SearchPorts
  ) {}

  async begin(
    input: JoinInputRaw,
    options?: BeginOptions
  ): Promise<JoinResult> {
    assertWireFormulasInput(input.formulas, 'matchmaking.begin');
    assertKeywordRecord(assert, input.data, 'matchmaking.begin: data');
    const attrs = resolveJoinAttrs(input, 'matchmaking.begin');
    const nowMs = this.ports.now();
    const iso = new Date(nowMs).toISOString();
    const signature = partitionSignatureFor(
      input.data,
      this.ports.schema.partitionKeys ?? []
    );
    const locksP = this.lockBeginTargets({
      signature,
      groupSize: attrs.groupSize,
      nowMs,
      iso,
      ownerId: input.ownerId,
    });
    const receiptP = readReceipt(this.tx, input, 'begin', isJoinResult);
    const authP = this.ports.authorizeBegin?.();
    void locksP.catch(() => undefined);
    void receiptP.catch(() => undefined);
    void authP?.catch(() => undefined);
    const { acceptedCount, owner } = await locksP;
    const receipt = await receiptP;
    if (receipt !== undefined) return receipt;
    await authP;
    if (!owner.available) {
      const result: JoinResult = {
        participantId: null,
        outcome: 'unavailable',
      };
      await writeReceipt(this.tx, { input, kind: 'begin', result, iso });
      return result;
    }
    return this.beginAvailable(
      input,
      {
        attrs,
        nowMs,
        iso,
        signature,
        currentId: owner.current_id,
        currentWaiting:
          owner.current_waiting == null
            ? undefined
            : Boolean(owner.current_waiting),
        acceptedOrder:
          acceptedCount === undefined ? undefined : acceptedCount + 1,
      },
      options
    );
  }

  private async lockBeginTargets(args: {
    readonly signature: string;
    readonly groupSize: number;
    readonly nowMs: number;
    readonly iso: string;
    readonly ownerId: string;
  }): Promise<{
    readonly acceptedCount: number | undefined;
    readonly owner: OwnerWithWaitingRow;
  }> {
    if (hasPostgresRowLocking(this.tx)) {
      const combined = await lockPartitionAndOwnerRowForBegin(this.tx, {
        partitionId: activePartitionId(args.signature, args.groupSize),
        signature: args.signature,
        groupSize: args.groupSize,
        nowMs: args.nowMs,
        ownerId: args.ownerId,
        guard: this.ports.beginGuard,
      });
      const acceptedCount =
        readCount(combined?.accepted_count) ??
        (await lockPartitionForBegin(this.tx, {
          signature: args.signature,
          groupSize: args.groupSize,
          nowMs: args.nowMs,
        }));
      const owner: OwnerWithWaitingRow =
        combined !== undefined && combined.owner_id !== null
          ? {
              current_id: combined.current_id,
              available: combined.available ?? true,
              current_waiting: combined.current_waiting,
            }
          : await lockOwnerWithWaiting(
              this.tx,
              args.ownerId,
              args.iso,
              this.ports.beginGuard
            );
      return { acceptedCount, owner };
    }
    const partitionP = lockPartitionForBegin(this.tx, {
      signature: args.signature,
      groupSize: args.groupSize,
      nowMs: args.nowMs,
    });
    const ownerP = lockOwnerWithWaiting(
      this.tx,
      args.ownerId,
      args.iso,
      this.ports.beginGuard
    );
    void partitionP.catch(() => undefined);
    void ownerP.catch(() => undefined);
    return { acceptedCount: await partitionP, owner: await ownerP };
  }

  private async beginAvailable(
    input: JoinInputRaw,
    args: {
      readonly attrs: ReturnType<typeof resolveJoinAttrs>;
      readonly nowMs: number;
      readonly iso: string;
      readonly signature: string;
      readonly currentId: string | null;
      readonly currentWaiting: boolean | undefined;
      readonly acceptedOrder: number | undefined;
    },
    options?: BeginOptions
  ): Promise<JoinResult> {
    if (args.currentId !== null) {
      const stillWaiting =
        args.currentWaiting !== undefined
          ? args.currentWaiting
          : (
              await this.tx.query(sql<{
                id: string;
              }>`SELECT id FROM matchmaking_waiting
                WHERE id = ${args.currentId} AND owner_id = ${input.ownerId} AND deleted_at IS NULL`)
            ).length > 0;
      if (stillWaiting) {
        const result: JoinResult = {
          participantId: args.currentId,
          outcome: 'already_waiting',
        };
        await writeReceipt(this.tx, {
          input,
          kind: 'begin',
          result,
          iso: args.iso,
        });
        return result;
      }
    }
    const participantId = searchIdFor(input.ownerId, input.requestId);
    const rating = primaryRating(
      input.data,
      this.ports.schema.primaryNumericKey
    );
    const result: JoinResult = { participantId, outcome: 'started' };
    const writes = [
      ...queueInsertSearchWrites(this.tx, {
        input,
        attrs: args.attrs,
        participantId,
        nowMs: args.nowMs,
        signature: args.signature,
        rating,
        bucket: primaryBucket(rating, this.ports.schema.bucketWidth ?? 50),
        acceptedOrder: args.acceptedOrder,
      }),
      writeReceipt(this.tx, { input, kind: 'begin', result, iso: args.iso }),
    ];
    if (options?.deferWrites !== undefined) {
      options.deferWrites(writes);
      return result;
    }
    await Promise.all(writes);
    return result;
  }

  async stop(input: SearchRequest): Promise<LeaveResult> {
    const nowMs = this.ports.now();
    const iso = new Date(nowMs).toISOString();
    await lockOwner(this.tx, input.ownerId, iso);
    const receipt = await readReceipt(this.tx, input, 'stop', isLeaveResult);
    if (receipt !== undefined) return receipt;
    const rows = await this.tx.query(sql<{
      id: string;
    }>`UPDATE matchmaking_waiting
      SET deleted_at = ${iso}, updated_at = ${iso}, ended_at = ${nowMs}
      WHERE id = ${input.participantId} AND owner_id = ${input.ownerId} AND deleted_at IS NULL
      RETURNING id`);
    const result = { removed: rows.length > 0 };
    await writeReceipt(this.tx, { input, kind: 'stop', result, iso });
    return result;
  }

  async change(
    input: SearchRequest,
    change: UpdateFormulasInputRaw
  ): Promise<UpdateFormulasResult> {
    assertWireFormulasInput(change.formulas, 'matchmaking.change');
    const iso = new Date(this.ports.now()).toISOString();
    await lockOwner(this.tx, input.ownerId, iso);
    const receipt = await readReceipt(
      this.tx,
      input,
      'change',
      isUpdateFormulasResult
    );
    if (receipt !== undefined) return receipt;
    const rows = await this.tx.query(sql<{
      id: string;
    }>`UPDATE matchmaking_waiting
      SET formulas = ${JSON.stringify(change.formulas)}, updated_at = ${iso}
      WHERE id = ${input.participantId} AND owner_id = ${input.ownerId} AND deleted_at IS NULL
      RETURNING id`);
    const result = { updated: rows.length > 0 };
    await writeReceipt(this.tx, { input, kind: 'change', result, iso });
    return result;
  }
}

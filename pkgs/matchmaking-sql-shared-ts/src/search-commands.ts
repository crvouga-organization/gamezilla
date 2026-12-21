import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { assertKeywordRecord } from '@pkgs/keyword-shared-ts/keyword';
import type { SearchRequest } from '@pkgs/matchmaking-root-shared-ts/identity';
import { searchIdFor } from '@pkgs/matchmaking-root-shared-ts/identity';
import {
  assertWireFormulasInput,
  resolveJoinAttrs,
} from '@pkgs/matchmaking-root-shared-ts/join-helpers';
import type {
  JoinInputRaw,
  UpdateFormulasInputRaw,
} from '@pkgs/matchmaking-root-shared-ts/matchmaking';
import type { MatchmakingSchema } from '@pkgs/matchmaking-root-shared-ts/schema';
import type {
  JoinResult,
  LeaveResult,
  UpdateFormulasResult,
} from '@pkgs/matchmaking-root-shared-ts/types';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  partitionSignatureFor,
  primaryBucket,
  primaryRating,
} from './matching';
import {
  isJoinResult,
  isLeaveResult,
  isUpdateFormulasResult,
  lockOwner,
  readReceipt,
  writeReceipt,
} from './owner-repository';
import { lockPartition } from './partition-lock';
import { queueInsertSearchWrites } from './search-insert';

export type SearchPorts = {
  readonly now: () => number;
  readonly schema: MatchmakingSchema;
  readonly authorizeBegin?: () => Promise<void>;
};

export class SearchCommands {
  constructor(
    private readonly tx: SqlTx,
    private readonly ports: SearchPorts
  ) {}

  async begin(input: JoinInputRaw): Promise<JoinResult> {
    assertWireFormulasInput(input.formulas, 'matchmaking.begin');
    assertKeywordRecord(assert, input.data, 'matchmaking.begin: data');
    const attrs = resolveJoinAttrs(input, 'matchmaking.begin');
    const nowMs = this.ports.now();
    const iso = new Date(nowMs).toISOString();
    const signature = partitionSignatureFor(
      input.data,
      this.ports.schema.partitionKeys ?? []
    );
    const partitionP = lockPartition(this.tx, {
      signature,
      groupSize: attrs.groupSize,
      nowMs,
    });
    const ownerP = lockOwner(this.tx, input.ownerId, iso);
    const receiptP = readReceipt(this.tx, input, 'begin', isJoinResult);
    const authP = this.ports.authorizeBegin?.();
    void partitionP.catch(() => undefined);
    void ownerP.catch(() => undefined);
    void receiptP.catch(() => undefined);
    void authP?.catch(() => undefined);
    await partitionP;
    const owner = await ownerP;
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
    return this.beginAvailable(input, {
      attrs,
      nowMs,
      iso,
      signature,
      currentId: owner.current_id,
    });
  }

  private async beginAvailable(
    input: JoinInputRaw,
    args: {
      readonly attrs: ReturnType<typeof resolveJoinAttrs>;
      readonly nowMs: number;
      readonly iso: string;
      readonly signature: string;
      readonly currentId: string | null;
    }
  ): Promise<JoinResult> {
    if (args.currentId !== null) {
      const waiting = await this.tx.query(sql<{
        id: string;
      }>`SELECT id FROM matchmaking_waiting
        WHERE id = ${args.currentId} AND owner_id = ${input.ownerId} AND deleted_at IS NULL`);
      if (waiting.length > 0) {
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
    await Promise.all([
      ...queueInsertSearchWrites(this.tx, {
        input,
        attrs: args.attrs,
        participantId,
        nowMs: args.nowMs,
        signature: args.signature,
        rating,
        bucket: primaryBucket(rating, this.ports.schema.bucketWidth ?? 50),
      }),
      writeReceipt(this.tx, { input, kind: 'begin', result, iso: args.iso }),
    ]);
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

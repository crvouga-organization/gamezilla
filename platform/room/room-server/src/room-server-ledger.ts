import { assert } from '@platform/assert-shared/singleton';
import type { CommitArgs } from '@platform/room-shared/room-server-types';
import type { RoomStorage } from '@platform/room-shared/server-core-storage';
import type {
  LogEntry,
  RoomEvent,
  RoomState,
} from '@platform/room-shared/types';
import {
  committedRoomEntries,
  reduceCommittedEntries,
} from './room-server-entries';

export type RoomCommit = Pick<
  CommitArgs<RoomEvent>,
  'commandId' | 'effects'
> & {
  readonly actorId?: string;
  readonly entries: LogEntry[];
};

type PlannedCommit<S extends RoomState> = {
  readonly commit: RoomCommit;
  readonly state: S;
};

type LedgerPorts<S extends RoomState> = {
  readonly storage: Pick<RoomStorage, 'commitCommand' | 'commitCommands'>;
  readonly topic: string;
  readonly now: () => number;
  readonly module: { reduce(state: S, event: RoomEvent): S };
  readonly mayWait: (commits: readonly RoomCommit[]) => boolean;
  readonly saved: (commits: readonly RoomCommit[]) => Promise<void>;
};

export class RoomLedger<S extends RoomState> {
  private staged: RoomCommit[] | null = null;
  private seq = 0;
  private current: S;
  private failed = false;

  constructor(
    initial: S,
    private readonly ports: LedgerPorts<S>
  ) {
    assert.record(initial, 'a room starts from a state');
    this.current = initial;
  }

  get state(): S {
    return this.current;
  }

  get lastSeq(): number {
    return this.seq;
  }

  get needsRestore(): boolean {
    return this.failed;
  }

  place(state: S, lastSeq: number): void {
    assert.nonNegativeInteger(lastSeq, 'a room log ends at a sequence number');
    this.current = state;
    this.seq = lastSeq;
    this.failed = false;
  }

  begin(): void {
    assert.equals(this.staged, null, 'a room starts over between batches');
    this.failed = false;
  }

  async commit(
    args: CommitArgs<RoomEvent>,
    options?: { readonly mayDefer?: boolean }
  ): Promise<void> {
    assert.nonEmptyString(args.commandId, 'commandId must be non-empty');
    const planned = this.plan(args);
    if (this.staged !== null) {
      this.staged.push(planned.commit);
      this.advance(planned);
      return;
    }
    await this.save([planned.commit], options?.mayDefer === true);
    this.advance(planned);
    await this.ports.saved([planned.commit]);
  }

  async tell(args: CommitArgs<RoomEvent>): Promise<void> {
    assert.equals(this.staged, null, 'a room says goodbye between batches');
    const planned = this.plan({ ...args, effects: [] });
    this.failed = true;
    this.advance(planned);
    await this.ports.saved([planned.commit]);
  }

  async together(work: () => Promise<void>): Promise<void> {
    assert.ok(this.staged === null, 'a room saves one batch at a time');
    const staged: RoomCommit[] = [];
    this.staged = staged;
    try {
      await work();
    } catch (error) {
      this.failed ||= staged.length > 0;
      throw error;
    } finally {
      this.staged = null;
    }
    if (staged.length === 0) return;
    await this.save(staged);
    await this.ports.saved(staged);
  }

  private plan(args: CommitArgs<RoomEvent>): PlannedCommit<S> {
    const entries = committedRoomEntries({
      events: args.events,
      base: this.seq,
      actor: args.actor,
      ts: this.ports.now(),
    });
    return {
      commit: {
        commandId: args.commandId,
        actorId: args.actor.id,
        effects: args.effects,
        entries,
      },
      state: reduceCommittedEntries(this.ports.module, this.current, entries),
    };
  }

  private advance({ commit, state }: PlannedCommit<S>): void {
    assert.equals(
      commit.entries[0]?.seq,
      this.seq + 1,
      'a room log continues without a gap'
    );
    this.current = state;
    this.seq += commit.entries.length;
  }

  private async save(
    commits: readonly RoomCommit[],
    mayDefer = false
  ): Promise<void> {
    assert.positive(commits.length, 'a room saves at least one change');
    const { mayWait, storage, topic } = this.ports;
    const options = mayDefer
      ? { mayWait: mayWait(commits), mayDefer: true }
      : { mayWait: mayWait(commits) };
    try {
      await saveCommits(storage, topic, commits, options);
    } catch (error) {
      this.failed = true;
      throw error;
    }
  }
}

async function saveCommits(
  storage: LedgerPorts<RoomState>['storage'],
  topic: string,
  commits: readonly RoomCommit[],
  options: { readonly mayWait: boolean; readonly mayDefer?: boolean }
): Promise<void> {
  if (
    (options.mayWait || options.mayDefer === true || commits.length > 1) &&
    storage.commitCommands !== undefined
  ) {
    await storage.commitCommands(topic, commits, options);
    return;
  }
  for (const { commandId, entries } of commits)
    await storage.commitCommand(topic, commandId, entries);
}

import { type ActorRef, openRemoteActor } from '@platform/actor-shared/actor';
import { assert } from '@platform/assert-shared/singleton';
import type { Clock, Timers } from '@platform/clock-shared/types';
import type { QueuedCommand } from '@platform/room-shared/core-storage';
import type {
  LogEntry,
  RoomError,
  RoomState,
} from '@platform/room-shared/types';
import {
  type ServerToClientWire,
  WIRE_VERSION,
} from '@platform/room-shared/wire';
import {
  type Projection,
  type RoomSeat,
  roomDefinition,
  type StateFrame,
  type Work,
} from './room-actor';
import { appendCommitted, dropQueued, rebase } from './room-client-core';
import { type Overlay, patchRoom, stateFrame } from './room-client-protocol';
import { answersIn, keepEntries, type StateEnv } from './room-client-wire';
import type { Receipts } from './room-receipt';

const MAX_BUFFERED_FRAMES = 256;
const ROOM_WORK_TIMEOUT_MS = 1000;
const RECOVERY_BATCH = 16;

type Remote = ActorRef<Work, Projection, never>;
type Options = {
  name: string;
  registry: string | null;
  seat: () => RoomSeat | null;
  clock: Clock;
  identity: string;
  env: PublicationEnv;
  timers: Timers;
  local: (frame: ServerToClientWire) => void;
  welcomed: (before: number) => void;
};

export class RoomInbox {
  private actor: Remote | null = null;
  private seed: RoomState | null = null;
  private known = new Set<QueuedCommand>();
  private timer: unknown = null;
  private disabled = false;
  private recovery: unknown = null;
  private busy = false;
  private readonly frames = new Set<ServerToClientWire>();
  constructor(private readonly options: Options) {}
  receive(frame: ServerToClientWire) {
    if (this.recovery !== null) {
      this.frames.add(frame);
      if (this.frames.size > MAX_BUFFERED_FRAMES) this.recover(1);
      return;
    }
    if (this.disabled || (!this.busy && !stateFrame(frame)))
      return this.local(frame);
    this.frames.add(frame);
    if (this.frames.size > MAX_BUFFERED_FRAMES) this.fallback();
    else if (!this.busy) void this.drain();
  }
  reset() {
    this.stop();
    this.frames.clear();
    this.finishRecovery();
  }
  private stop() {
    assert.ok(
      !this.busy || this.actor !== null,
      'pending reduction requires a room actor'
    );
    if (this.timer !== null) this.options.timers.clearTimeout(this.timer);
    this.timer = null;
    this.actor?.stop();
    this.actor = null;
    this.seed = null;
    this.known.clear();
    this.busy = false;
  }
  private local(frame: ServerToClientWire) {
    if (frame.kind === 'rejected') this.known.clear();
    this.options.local(frame);
  }
  private fallback() {
    assert.ok(this.frames.size > 0, 'fallback requires pending frames');
    this.disabled = true;
    this.stop();
    if (this.frames.size === 1) return this.recover(1);
    this.recovery = this.options.timers.setInterval(
      () => this.recover(RECOVERY_BATCH),
      1
    );
    this.recover(RECOVERY_BATCH);
  }
  private finishRecovery() {
    assert.equals(
      this.frames.size,
      0,
      'room recovery must drain or clear all buffered frames before stopping'
    );
    if (this.recovery !== null)
      this.options.timers.clearInterval(this.recovery);
    this.recovery = null;
  }
  private recover(limit: number) {
    const start = this.options.clock.now();
    let count = 0;
    for (const frame of this.frames) {
      this.frames.delete(frame);
      this.local(frame);
      if (++count >= limit || this.options.clock.now() - start >= 1) break;
    }
    if (this.frames.size === 0) this.finishRecovery();
  }
  private open() {
    assert.ok(!this.disabled, 'disabled room actor cannot open');
    const { name, env, registry } = this.options;
    if (this.actor) return this.actor;
    this.actor = openRemoteActor(
      roomDefinition(name, env.core.module, registry)
    );
    this.disabled = this.actor === null;
    return this.actor;
  }
  async restore(entries: LogEntry[]) {
    const { timers, env } = this.options;
    assert.ok(
      !this.busy && env.core.lastSeq === 0 && !env.core.synced,
      'saved state loads before the first network sync'
    );
    if (this.disabled) return;
    const actor = this.open();
    if (!actor) return;
    const frame = {
      v: WIRE_VERSION,
      kind: 'welcome',
      entries,
      fromSeq: 0,
      lastSeq: entries.length,
    } as const;
    const timeout = timers.setTimeout(actor.stop, ROOM_WORK_TIMEOUT_MS);
    try {
      const work = this.prepare(frame);
      const result = await actor.ask(work);
      if (result.reset || !result.synced || result.appended !== entries.length)
        return;
      const restored = materialize(work, result, env.core.committed);
      if (!restored) return;
      this.seed = restored.committed;
      return restored.committed;
    } finally {
      timers.clearTimeout(timeout);
      if (!this.seed) this.stop();
    }
  }
  private async drain() {
    assert.ok(!this.busy, 'room inbox must have a single reader');
    const { timers } = this.options;
    for (const frame of this.frames) {
      if (!stateFrame(frame)) {
        this.frames.delete(frame);
        this.local(frame);
        continue;
      }
      const actor = this.open();
      if (!actor) return this.fallback();
      const work = this.work(frame);
      this.busy = true;
      this.timer = timers.setTimeout(
        () => this.fallback(),
        ROOM_WORK_TIMEOUT_MS
      );
      const result = await actor.ask(work).catch(() => null);
      if (actor !== this.actor) return;
      timers.clearTimeout(this.timer);
      this.timer = null;
      if (!result || !this.accept(work, result)) return this.fallback();
      if (actor !== this.actor) return;
      if (frame.kind === 'welcome' && !result.reset)
        this.options.welcomed(work.lastSeq);
    }
    this.busy = false;
  }
  private accept(work: Work, result: Projection) {
    assert.ok(
      this.busy && this.frames.has(work.frame),
      'only pending room work can publish'
    );
    const { env, seat } = this.options;
    const { core } = env;
    if (result.reset) {
      this.frames.delete(work.frame);
      this.seed = null;
      this.known.clear();
      this.local(work.frame);
      return true;
    }
    const publication = materialize(work, result, core.committed);
    if (!publication) return false;
    const current = seat();
    const raced =
      core.queue.length !== work.queue.length ||
      work.seat?.clientId !== current?.clientId ||
      work.seat?.host !== current?.host;
    if (raced || result.overlay === 'local') this.known.clear();
    this.frames.delete(work.frame);
    this.seed = publication.committed;
    publish(env, work.frame, publication, raced);
    return true;
  }
  private work(frame: StateFrame): Work {
    assert.ok(
      this.actor !== null && this.frames.has(frame),
      'room work requires a live actor and queued frame'
    );
    return this.prepare(frame);
  }
  private prepare(frame: StateFrame): Work {
    assert.ok(this.actor !== null, 'room projections require a live actor');
    const { env, identity, registry, clock, seat } = this.options;
    const { lastSeq, synced, hasSyncedState, committed, queue, optimistic } =
      env.core;
    const seed = this.seed === committed ? null : committed;
    if (seed !== null) this.known.clear();
    const pending = queue.map((command) =>
      this.known.has(command)
        ? command.id
        : { command, events: optimistic.get(command.id) ?? null }
    );
    this.known = new Set(queue);
    return {
      identity,
      seed,
      lastSeq,
      synced,
      hasSyncedState,
      registry,
      seat: seat(),
      at: clock.now(),
      queue: pending,
      frame,
    };
  }
}

type PublicationEnv = StateEnv & {
  readonly receipts: Pick<Receipts, 'reject'>;
  readonly reportError: (err: RoomError) => void;
};
type Publication = {
  committed: RoomState;
  display: RoomState;
  result: Projection;
  suffix: LogEntry[];
};

function verifiedSuffix(work: Work, result: Projection) {
  const { frame, lastSeq } = work;
  if (
    result.baseSeq !== lastSeq ||
    result.lastSeq !== lastSeq + result.appended
  )
    return null;
  const suffix =
    frame.kind === 'rejected'
      ? []
      : frame.entries.filter((entry) => entry.seq > lastSeq);
  if (
    suffix.length === 0 ||
    !suffix.every((entry, i) => entry.seq === lastSeq + i + 1)
  )
    return result.appended === 0 && result.committed.length === 0 ? [] : null;
  return result.notify && suffix.length === result.appended ? suffix : null;
}

function pendingIds(work: Work, ack: boolean) {
  const ids = new Set(
    work.queue.map((q) => (typeof q === 'string' ? q : q.command.id))
  );
  if (ack) for (const id of answeredIds(work.frame)) ids.delete(id);
  return ids;
}

function answeredIds(frame: StateFrame): readonly string[] {
  if (frame.kind === 'welcome') return [];
  return frame.kind === 'rejected'
    ? [frame.commandId]
    : answersIn(frame).map(({ id }) => id);
}

function validQueue(work: Work, result: Projection) {
  const { frame } = work;
  if (frame.kind === 'rejected' && (!result.ack || !result.notify))
    return false;
  if (frame.kind === 'welcome' && result.ack) return false;
  if (result.overlay === null || result.overlay === 'local') return true;
  const ids = pendingIds(work, result.ack);
  return (
    result.overlay.predictions.every(([id]) => ids.has(id)) &&
    result.overlay.effects.every(([id]) => ids.has(id))
  );
}

function materialize(
  work: Work,
  result: Projection,
  before: RoomState
): Publication | null {
  const suffix = verifiedSuffix(work, result);
  if (!suffix || !validQueue(work, result)) return null;
  try {
    const committed = patchRoom(before, result.committed);
    const { overlay } = result;
    const display =
      overlay === null || overlay === 'local'
        ? committed
        : patchRoom(committed, overlay.display);
    return { result, committed, display, suffix };
  } catch {
    return null;
  }
}

function installOverlay(
  core: StateEnv['core'],
  overlay: Overlay,
  display: RoomState
) {
  core.display = display;
  for (const [id, events] of overlay.predictions) {
    if (events === null) core.optimistic.delete(id);
    else core.optimistic.set(id, events);
  }
  if (core.effects === null) return;
  core.effects.clear();
  for (const [id, effects] of overlay.effects)
    core.effects.remember(id, effects);
  void core.effects.refresh(core.queue.map((q) => q.id));
}

function applyQueue(
  env: PublicationEnv,
  frame: StateFrame,
  publication: Publication,
  raced: boolean
) {
  const { core, persist } = env;
  const { result, display } = publication;
  const { overlay } = result;
  const answered = result.ack ? answeredIds(frame) : [];
  for (const id of answered) dropQueued(core, id);
  if (answered.length > 0) persist.queueChanged();
  if (raced || overlay === 'local') rebase(core);
  else if (overlay) installOverlay(core, overlay, display);
  else if (result.appended > 0) {
    void core.effects?.refresh(core.queue.map((q) => q.id));
  }
}

function settle(
  { receipts, reportError }: PublicationEnv,
  frame: StateFrame,
  { ack, lastSeq }: Projection
) {
  if (ack && frame.kind === 'committed')
    for (const { id, entries } of answersIn(frame))
      receipts.commit(id, entries, lastSeq);
  if (frame.kind !== 'rejected') return;
  receipts.reject(frame.commandId, frame.error);
  reportError(frame.error);
}

function publish(
  env: PublicationEnv,
  frame: StateFrame,
  publication: Publication,
  raced: boolean
) {
  const { core } = env;
  const { result, committed, suffix } = publication;
  if (!result.notify) {
    if (result.sync) env.sendSync();
    return;
  }
  if (suffix.length > 0 && frame.kind !== 'rejected') {
    appendCommitted(core, suffix, undefined, committed);
    keepEntries(env, frame, suffix);
  }
  core.synced = result.synced;
  core.hasSyncedState = result.hasSyncedState;
  applyQueue(env, frame, publication, raced);
  settle(env, frame, result);
  env.notify();
  if (result.sync) env.sendSync();
  if (result.flush) env.flushOutbound();
}

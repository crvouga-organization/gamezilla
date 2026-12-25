import { type ActorRef, openActor } from '@platform/actor-shared/actor';
import { assert } from '@platform/assert-shared/singleton';
import type { Clock, Timers } from '@platform/clock-shared/types';
import type { RoomState } from '@platform/room-shared/types';
import type { ServerToClientWire } from '@platform/room-shared/wire';
import {
  type Projection,
  roomDefinition,
  type StateFrame,
  type Work,
} from './room-actor';
import { rebase } from './room-client-core';
import {
  applyCommitted,
  applyWelcome,
  type StateEnv,
} from './room-client-wire';

const MAX_BUFFERED_FRAMES = 256;
const ROOM_WORK_TIMEOUT_MS = 1000;

type Remote = ActorRef<Work, Projection, never>;
type Options = {
  name: string;
  registry: string | null;
  clock: Clock;
  identity: string;
  env: StateEnv;
  timers: Timers;
  local: (frame: ServerToClientWire) => void;
  welcomed: (before: number) => void;
};

function publish(
  env: StateEnv,
  frame: StateFrame,
  result: Projection,
  pending: number
) {
  if (!result.notify) {
    if (result.sync) env.sendSync();
    return;
  }
  const { core, persist, receipts } = env;
  updateHistory(env, frame, result);
  const raced = core.queue.length !== pending;
  core.lastSeq = result.lastSeq;
  core.synced = result.synced;
  core.hasSyncedState = result.hasSyncedState;
  core.committed = result.committed;
  if (
    result.ack &&
    frame.kind === 'committed' &&
    frame.commandId !== undefined
  ) {
    core.queue = core.queue.filter((command) => command.id !== frame.commandId);
    persist.queueChanged();
    receipts.commit(frame.commandId, frame.entries, result.lastSeq);
  }
  if (raced) rebase(core);
  else {
    core.display = result.display;
    core.optimistic.clear();
    for (const [id, events] of result.optimistic)
      core.optimistic.set(id, events);
  }
  env.notify();
  if (result.sync) env.sendSync();
  if (result.flush) env.flushOutbound();
}

export class RoomInbox {
  private actor: Remote | null = null;
  private seed: RoomState | null = null;
  private timer: unknown = null;
  private disabled = false;
  private busy = false;
  private readonly frames = new Set<ServerToClientWire>();
  constructor(private readonly options: Options) {}
  receive(frame: ServerToClientWire) {
    if (
      this.disabled ||
      (!this.busy && frame.kind !== 'committed' && frame.kind !== 'welcome')
    )
      return this.options.local(frame);
    this.frames.add(frame);
    if (this.frames.size > MAX_BUFFERED_FRAMES) this.fallback();
    else if (!this.busy) void this.drain();
  }
  reset() {
    this.stop();
    this.frames.clear();
  }
  private stop() {
    assert.ok(
      !this.busy || this.actor !== null,
      'pending reduction requires a room actor'
    );
    if (this.timer !== null) this.options.timers.clearTimeout(this.timer);
    this.actor?.stop();
    this.actor = null;
    this.seed = null;
    this.busy = false;
  }
  private fallback() {
    assert.ok(this.frames.size > 0, 'fallback requires pending frames');
    this.disabled = true;
    this.stop();
    for (const frame of this.frames) {
      this.frames.delete(frame);
      this.options.local(frame);
    }
  }
  private open() {
    assert.ok(!this.disabled, 'disabled room actor cannot open');
    const { name, env } = this.options;
    if (this.actor) return this.actor;
    try {
      const actor = openActor(roomDefinition(name, env.core.module));
      if (actor.remote) {
        this.actor = actor;
        return actor;
      }
      actor.stop();
    } catch {
      this.disabled = true;
      return null;
    }
    this.disabled = true;
    return null;
  }
  private async drain() {
    assert.ok(!this.busy, 'room inbox must have a single reader');
    const { env, timers } = this.options;
    for (const frame of this.frames) {
      if (frame.kind !== 'welcome' && frame.kind !== 'committed') {
        this.frames.delete(frame);
        this.options.local(frame);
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
      if (!result || !matchesCursor(work, result)) return this.fallback();
      this.frames.delete(frame);
      publishFrame(env, work, result);
      if (actor !== this.actor) return;
      this.seed = result.committed;
      if (frame.kind === 'welcome') this.options.welcomed(work.lastSeq);
    }
    this.busy = false;
  }
  private work(frame: StateFrame): Work {
    const { env, identity, registry, clock } = this.options;
    const { lastSeq, synced, hasSyncedState, committed, queue } = env.core;
    const seed = this.seed === committed ? null : committed;
    return {
      identity,
      seed,
      lastSeq,
      synced,
      hasSyncedState,
      registry,
      at: clock.now(),
      queue: registry === null ? queue.slice() : [],
      frame,
    };
  }
}

function matchesCursor(work: Work, result: Projection) {
  return (
    result.appended >= 0 &&
    result.appended <= work.frame.entries.length &&
    result.lastSeq === (result.reset ? 0 : work.lastSeq) + result.appended
  );
}

function updateHistory(
  { core, receipts, persist }: StateEnv,
  frame: StateFrame,
  result: Projection
) {
  if (result.invalidated) {
    receipts.end('invalidated');
    core.queue = [];
    persist.queueChanged();
  }
  if (result.reset) {
    core.entries = [];
    core.logView = null;
    persist.resetCommitted();
  }
  if (result.appended > 0) {
    const entries = frame.entries.filter((entry) => entry.seq > core.lastSeq);
    for (const entry of entries) core.entries.push(entry);
    core.logView = null;
    persist.appendCommitted(entries);
  }
}

function publishFrame(env: StateEnv, work: Work, result: Projection) {
  const { frame, registry, queue } = work;
  if (registry === null) return publish(env, frame, result, queue.length);
  const local = { ...env, reduced: result.committed };
  if (frame.kind === 'welcome') applyWelcome(local, frame);
  else applyCommitted(local, frame);
}

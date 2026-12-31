import { assert } from '@platform/assert-shared/singleton';
import type { Message } from '@platform/message-shared/message';
import type { LiveRoomPorts } from '@platform/room-shared/runtime';
import type { RoomState } from '@platform/room-shared/types';
import { hashControlToken } from '@product/game-matchmaking-shared/multiplayer-device-control';
import { readMatchSeatControls } from '@product/game-matchmaking-shared/simulation-execution';
import { decideResourceGrant } from '@product/permissions-shared/decide-for-actor';
import type { SpacePresenceRole } from '@product/permissions-shared/permission-catalog';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { SpaceDeviceControlAttr } from '@product/spaces-device-shared/space-device-state';
import { isViewingSpaceClient } from '@product/spaces-device-shared/space-presence-client-id';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import type { MatchSimulationControl as ControlProof } from './simulation-match-input';

const MATCH_CONTROL_REFRESH_MS = 250;

function roomPresence(
  state: RoomState,
  identity: string
): SpacePresenceRole | null {
  if (!Object.hasOwn(SpaceMembersRoomAttr.seats.from(state), identity))
    return null;
  return SpaceMembersRoomAttr.hostMemberId.from(state) === identity
    ? 'host'
    : 'guest';
}

function mayControl(state: RoomState, identity: string): boolean {
  return decideResourceGrant({
    actorId: identity,
    key: PERMISSION.gameMultiplayerControl,
    scope: { spacePresence: roomPresence(state, identity) },
  }).allowed;
}

function owns(
  state: RoomState,
  identity: string,
  proof: ControlProof
): boolean {
  const control = SpaceDeviceControlAttr.controls.from(state)[identity];
  return (
    !SpaceMembersRoomAttr.stopped.from(state) &&
    mayControl(state, identity) &&
    isViewingSpaceClient(proof.clientId) &&
    control?.clientId === proof.clientId &&
    control.token === proof.token &&
    SpaceDeviceControlAttr.roster
      .from(state)
      .some(
        (actor) => actor.id === identity && actor.clientId === proof.clientId
      )
  );
}

function sameControl(
  previous: ControlProof | undefined,
  next: ControlProof
): boolean {
  return (
    previous?.token === next.token &&
    previous.clientId === next.clientId &&
    previous.spaceId === next.spaceId
  );
}

function standaloneEntryMatches(
  state: RoomState,
  identity: string,
  clientId: string,
  tokenHash: string
): boolean {
  const controls = readMatchSeatControls(state);
  const stored = Object.hasOwn(controls, identity)
    ? controls[identity]
    : undefined;
  return (
    stored !== undefined &&
    stored.clientId === clientId &&
    stored.tokenHash === tokenHash
  );
}

type TrackedEntry = {
  readonly proof: ControlProof;
  readonly tokenHash?: string;
};

export class MatchSimulationControl {
  private readonly tracked = new Map<string, TrackedEntry>();
  private readonly pendingReads = new Map<() => void, unknown>();
  private latestState: RoomState = {};
  private timer: unknown;
  private disposed = false;
  private refreshing = false;

  constructor(
    private readonly ports: LiveRoomPorts<Message>,
    private readonly reset: () => void
  ) {}

  stateChanged(state: RoomState): void {
    assert.defined(
      this.ports,
      'match simulation control requires room ports on state change'
    );
    this.latestState = state;
    if (this.disposed) return;
    let changed = false;
    for (const [identity, entry] of this.tracked) {
      if (entry.proof.spaceId !== undefined) continue;
      if (
        entry.tokenHash !== undefined &&
        standaloneEntryMatches(
          state,
          identity,
          entry.proof.clientId,
          entry.tokenHash
        )
      )
        continue;
      this.tracked.delete(identity);
      changed = true;
    }
    if (changed) this.reset();
    if (!this.hasSpaceTracked()) this.stopTimer();
  }

  private hasSpaceTracked(): boolean {
    for (const entry of this.tracked.values()) {
      if (entry.proof.spaceId !== undefined) return true;
    }
    return false;
  }

  private async valid(identity: string, proof: ControlProof): Promise<boolean> {
    if (this.disposed || this.ports.readRoom === undefined) return false;
    const deadline = Promise.withResolvers<null>();
    const expire = () => deadline.resolve(null);
    const timer = this.ports.timers.setTimeout(
      expire,
      MATCH_CONTROL_REFRESH_MS
    );
    this.pendingReads.set(expire, timer);
    try {
      const state = await Promise.race([
        this.ports.readRoom(`space:${proof.spaceId}`),
        deadline.promise,
      ]);
      return (
        state !== null &&
        this.pendingReads.has(expire) &&
        owns(state, identity, proof)
      );
    } catch {
      return false;
    } finally {
      if (this.pendingReads.delete(expire))
        this.ports.timers.clearTimeout(timer);
    }
  }

  private async acceptStandalone(
    identity: string,
    proof: ControlProof
  ): Promise<boolean> {
    if (
      this.disposed ||
      proof.clientId.length === 0 ||
      proof.token.length === 0
    ) {
      return false;
    }
    const tokenHash = await hashControlToken(proof.token);
    if (this.disposed) return false;
    const previous = this.tracked.get(identity);
    const valid = standaloneEntryMatches(
      this.latestState,
      identity,
      proof.clientId,
      tokenHash
    );
    if (!valid) {
      if (sameControl(previous?.proof, proof)) {
        this.tracked.delete(identity);
        this.reset();
        if (!this.hasSpaceTracked()) this.stopTimer();
      }
      return false;
    }
    if (previous !== undefined && !sameControl(previous.proof, proof)) {
      this.reset();
    }
    this.tracked.set(identity, {
      proof: { clientId: proof.clientId, token: proof.token },
      tokenHash,
    });
    if (!this.hasSpaceTracked()) this.stopTimer();
    return true;
  }

  async accept(identity: string, proof: ControlProof): Promise<boolean> {
    if (proof.spaceId === undefined) {
      return this.acceptStandalone(identity, proof);
    }
    const valid = await this.valid(identity, proof);
    if (this.disposed) return false;
    const previous = this.tracked.get(identity);
    if (!valid) {
      if (sameControl(previous?.proof, proof)) {
        this.tracked.delete(identity);
        this.reset();
      }
      return false;
    }
    if (previous !== undefined && !sameControl(previous.proof, proof))
      this.reset();
    const { spaceId, clientId, token } = proof;
    this.tracked.set(identity, { proof: { spaceId, clientId, token } });
    this.schedule();
    return true;
  }

  private schedule(): void {
    assert.defined(
      this.ports.timers,
      'match simulation control requires timers to schedule refresh'
    );
    if (this.disposed || this.timer !== undefined || !this.hasSpaceTracked())
      return;
    this.timer = this.ports.timers.setInterval(() => {
      void this.refresh();
    }, MATCH_CONTROL_REFRESH_MS);
  }

  private stopTimer(): void {
    assert.defined(
      this.ports.timers,
      'match simulation control requires timers to stop refresh'
    );
    if (this.timer !== undefined) this.ports.timers.clearInterval(this.timer);
    this.timer = undefined;
  }

  private async refresh(): Promise<void> {
    assert.defined(
      this.ports.enqueue,
      'match simulation control requires enqueue port to refresh'
    );
    if (this.refreshing || this.disposed) return;
    this.refreshing = true;
    const spaceEntries = [...this.tracked].filter(
      ([, entry]) => entry.proof.spaceId !== undefined
    );
    const checked = await Promise.all(
      spaceEntries.map(async ([identity, entry]) => ({
        identity,
        entry,
        valid: await this.valid(identity, entry.proof),
      }))
    );
    this.ports.enqueue(() => {
      this.refreshing = false;
      if (this.disposed) return;
      let changed = false;
      for (const { identity, entry, valid } of checked) {
        if (valid || this.tracked.get(identity) !== entry) continue;
        this.tracked.delete(identity);
        changed = true;
      }
      if (changed) this.reset();
      if (!this.hasSpaceTracked()) this.stopTimer();
    });
  }

  clear(): void {
    assert.defined(
      this.ports.timers,
      'match simulation control requires timers to clear pending reads'
    );
    for (const [expire, timer] of this.pendingReads) {
      this.ports.timers.clearTimeout(timer);
      expire();
    }
    this.pendingReads.clear();
    this.stopTimer();
    this.tracked.clear();
  }

  dispose(): void {
    assert.defined(
      this.ports,
      'match simulation control requires room ports on dispose'
    );
    this.disposed = true;
    this.clear();
  }
}

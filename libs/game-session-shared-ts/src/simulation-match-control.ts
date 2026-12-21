import { decideResourceGrant } from '@libs/permissions-shared-ts/decide-resource-grant';
import type { SpacePresenceRole } from '@libs/permissions-shared-ts/permission-catalog';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { SpaceDeviceControlAttr } from '@libs/spaces-device-shared-ts/space-device-state';
import { isViewingSpaceClient } from '@libs/spaces-device-shared-ts/space-presence-client-id';
import { SpaceMembersRoomAttr } from '@libs/spaces-shared-ts/space-members-messages';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Message } from '@pkgs/message-shared-ts/message';
import type { LiveRoomPorts } from '@pkgs/room-root-shared-ts/runtime';
import type { RoomState } from '@pkgs/room-root-shared-ts/types';
import type { MatchSimulationControl as ControlProof } from './simulation-match-input';

export const MATCH_CONTROL_REFRESH_MS = 250;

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

export class MatchSimulationControl {
  private readonly tracked = new Map<string, ControlProof>();
  private readonly pendingReads = new Map<() => void, unknown>();
  private timer: unknown;
  private disposed = false;
  private refreshing = false;

  constructor(
    private readonly ports: LiveRoomPorts<Message>,
    private readonly reset: () => void
  ) {}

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

  async accept(identity: string, proof: ControlProof): Promise<boolean> {
    const valid = await this.valid(identity, proof);
    if (this.disposed) return false;
    const previous = this.tracked.get(identity);
    if (!valid) {
      if (sameControl(previous, proof)) {
        this.tracked.delete(identity);
        this.reset();
      }
      return false;
    }
    if (previous !== undefined && !sameControl(previous, proof)) this.reset();
    const { spaceId, clientId, token } = proof;
    this.tracked.set(identity, { spaceId, clientId, token });
    this.schedule();
    return true;
  }

  private schedule(): void {
    assert.defined(
      this.ports.timers,
      'match simulation control requires timers to schedule refresh'
    );
    if (this.disposed || this.timer !== undefined || this.tracked.size === 0)
      return;
    this.timer = this.ports.timers.setInterval(() => {
      void this.refresh();
    }, MATCH_CONTROL_REFRESH_MS);
  }

  private async refresh(): Promise<void> {
    assert.defined(
      this.ports.enqueue,
      'match simulation control requires enqueue port to refresh'
    );
    if (this.refreshing || this.disposed) return;
    this.refreshing = true;
    const checked = await Promise.all(
      [...this.tracked].map(async ([identity, proof]) => ({
        identity,
        proof,
        valid: await this.valid(identity, proof),
      }))
    );
    this.ports.enqueue(() => {
      this.refreshing = false;
      if (this.disposed) return;
      let changed = false;
      for (const { identity, proof, valid } of checked) {
        if (valid || this.tracked.get(identity) !== proof) continue;
        this.tracked.delete(identity);
        changed = true;
      }
      if (changed) this.reset();
      if (this.tracked.size === 0) this.clear();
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
    if (this.timer !== undefined) this.ports.timers.clearInterval(this.timer);
    this.timer = undefined;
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

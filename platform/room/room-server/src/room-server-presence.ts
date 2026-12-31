import { assert } from '@platform/assert-shared/singleton';
import { ROOM_PRESENCE_IDENTITY } from '@platform/room-shared/builtin';
import {
  NO_GRANTS,
  type RoomAttachment,
  type RoomConnection,
} from '@platform/room-shared/room-server-types';
import type { RoomServiceReceipt } from '@platform/room-shared/room-service';
import { withoutServiceGrant } from '@platform/room-shared/service-identity';
import type {
  RoomActor,
  RoomCommandPayload,
  RoomPresenceDetails,
  RoomState,
} from '@platform/room-shared/types';
import {
  changedPresence,
  hasAuthority,
  participates,
  participatingConnections,
} from './room-server-connections';
import type { RoomDispatch } from './room-server-dispatch';

function detachConnection(
  connections: Map<string, RoomConnection>,
  id: string,
  onDeparted: (conn: RoomConnection, authorityBefore: boolean) => void
): boolean {
  const conn = connections.get(id);
  if (conn === undefined) return false;
  const authority = hasAuthority(connections);
  connections.delete(id);
  onDeparted(conn, authority);
  return true;
}

function disconnectConnections(
  connections: Map<string, RoomConnection>,
  identity: string | null,
  onDeparted: (conn: RoomConnection, authorityBefore: boolean) => void
): boolean {
  const authority = hasAuthority(connections);
  const removed: RoomConnection[] = [];
  for (const conn of [...connections.values()])
    if (identity === null || conn.actor.id === identity) {
      connections.delete(conn.id);
      removed.push(conn);
    }
  for (const conn of removed) onDeparted(conn, authority);
  return removed.length > 0;
}

export type PresencePorts<S extends RoomState, Identity> = {
  readonly module: Pick<
    RoomDispatch<S, Identity>['connections'],
    'knowsItsPeople' | 'presenceCommand' | 'presentActor' | 'view'
  >;
  readonly connections?: Map<string, RoomConnection>;
  readonly state: () => S;
  readonly authorities?: () => readonly string[];
  readonly roster: () => readonly RoomActor[];
  readonly participatingConnections?: () => readonly RoomConnection[];
  readonly now: () => number;
  readonly identity: Identity | string;
  readonly enqueue: (work: () => Promise<void>) => Promise<void>;
  readonly inject: (
    args: {
      readonly id: string;
      readonly payload: RoomCommandPayload;
      readonly identity: Identity | string;
    },
    grants: readonly string[]
  ) => Promise<RoomServiceReceipt>;
};

const NOBODY = '[]';

function validConnectedAt(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isSafeInteger(value) && value >= 0
    ? value
    : fallback;
}

function minConnectedAt(
  connections: readonly RoomConnection[] | undefined,
  roster: readonly RoomActor[],
  nowMs: number
): Readonly<Record<string, number>> {
  const out: Record<string, number> = {};
  if (connections === undefined) {
    for (const actor of roster) out[actor.id] = nowMs;
    return out;
  }
  for (const conn of connections) {
    const value = validConnectedAt(conn.connectedAt, nowMs);
    const current = out[conn.actor.id];
    out[conn.actor.id] =
      current === undefined ? value : Math.min(current, value);
  }
  return out;
}

export class RoomPresenceSync<S extends RoomState, Identity> {
  private key = NOBODY;
  private isOwed = false;
  private seq = 0;
  private readonly pendingDeparted = new Set<string>();

  constructor(private readonly ports: PresencePorts<S, Identity>) {}

  note(): void {
    if (this.ports.module.presenceCommand === undefined) return;
    this.ports.enqueue(() => this.sync()).catch(noop);
  }

  noteDeparted(actorId: string): void {
    assert.nonEmptyString(actorId, 'departed actor id must be non-empty');
    this.pendingDeparted.add(actorId);
  }

  noteConnectionDeparted(conn: RoomConnection, authorityBefore: boolean): void {
    if (
      participates(conn, authorityBefore) &&
      this.ports.module.presentActor?.(conn.actor) !== false
    )
      this.noteDeparted(conn.actor.id);
  }

  readonly departed = (
    conn: RoomConnection,
    authorityBefore: boolean
  ): void => {
    this.noteConnectionDeparted(conn, authorityBefore);
  };

  noteActorDeparted(actor: RoomActor, grants: readonly string[]): void {
    const connections = this.ports.connections;
    assert.defined(connections, 'presence sync requires room connections');
    const sanitized = withoutServiceGrant(grants);
    const view = this.ports.module.view?.(sanitized) ?? { mode: 'full' };
    this.noteConnectionDeparted(
      { id: '', send: noop, actor, view, grants: sanitized },
      hasAuthority(connections)
    );
  }

  detach(id: string): boolean {
    const connections = this.ports.connections;
    assert.defined(connections, 'presence sync requires room connections');
    return detachConnection(connections, id, this.departed);
  }

  disconnect(identity: string | null): boolean {
    const connections = this.ports.connections;
    assert.defined(connections, 'presence sync requires room connections');
    return disconnectConnections(connections, identity, this.departed);
  }

  noteIfOwed(): void {
    if (this.isOwed) this.note();
  }

  startOver(): void {
    assert.string(this.key, 'a room remembers who was here');
    this.key = NOBODY;
    this.pendingDeparted.clear();
    this.note();
  }

  private resolveSnapshot(): {
    readonly connections: readonly RoomConnection[] | undefined;
    readonly roster: readonly RoomActor[];
  } {
    const { presentActor } = this.ports.module;
    const rawConnections =
      this.ports.participatingConnections?.() ??
      (this.ports.connections === undefined
        ? undefined
        : participatingConnections(this.ports.connections));
    if (rawConnections !== undefined) {
      const connections =
        presentActor === undefined
          ? rawConnections
          : rawConnections.filter((conn) => presentActor(conn.actor));
      return { connections, roster: connections.map((conn) => conn.actor) };
    }
    const connected = this.ports.roster();
    const roster =
      presentActor === undefined ? connected : connected.filter(presentActor);
    return { connections: undefined, roster };
  }

  private async publish(
    payload: RoomCommandPayload | null | undefined,
    nowMs: number
  ): Promise<void> {
    assert.nonNegativeInteger(
      this.seq,
      'presence sync sequence must be a nonnegative integer'
    );
    assert.nonNegativeInteger(
      nowMs,
      'presence publish timestamp must be a nonnegative integer'
    );
    if (payload === null || payload === undefined) return;
    this.seq += 1;
    await this.ports.inject(
      {
        id: `presence:${String(nowMs)}:${String(this.seq)}`,
        payload,
        identity: this.ports.identity,
      },
      NO_GRANTS
    );
  }

  private async sync(): Promise<void> {
    assert.nonNegativeInteger(
      this.seq,
      'presence sync sequence must be a nonnegative integer'
    );
    const { knowsItsPeople, presenceCommand } = this.ports.module;
    this.isOwed = knowsItsPeople?.(this.ports.state()) === false;
    if (this.isOwed) {
      this.pendingDeparted.clear();
      return;
    }
    const { connections, roster } = this.resolveSnapshot();
    const presentSet = new Set(roster.map((actor) => actor.id));
    const change = changedPresence(this.key, roster);
    const departed = [...this.pendingDeparted]
      .filter((id) => !presentSet.has(id))
      .sort();
    if (change === null && departed.length === 0) return;
    const nowMs = this.ports.now();
    const details: RoomPresenceDetails = {
      departed,
      connectedAt: minConnectedAt(connections, roster, nowMs),
    };
    const present = change === null ? [...presentSet].sort() : change.present;
    const authorities =
      this.ports.authorities?.() ??
      (this.ports.connections === undefined
        ? undefined
        : authorityActorIds(this.ports.connections));
    const payload = presenceCommand?.(
      this.ports.state(),
      present,
      roster,
      authorities,
      details
    );
    await this.publish(payload, nowMs);
    if (change !== null) this.key = change.key;
    for (const id of departed) this.pendingDeparted.delete(id);
  }
}

export function withConnectedAt<Identity>(
  attachment: RoomAttachment<Identity>,
  nowMs: number
): RoomAttachment<Identity> {
  const { connectedAt, silent } = attachment;
  const resolved =
    typeof connectedAt === 'number' &&
    Number.isSafeInteger(connectedAt) &&
    connectedAt >= 0
      ? connectedAt
      : silent
        ? undefined
        : nowMs;
  if (resolved === undefined) {
    const { connectedAt: _drop, ...rest } = attachment;
    return rest;
  }
  return { ...attachment, connectedAt: resolved };
}

export function openRoomPresence<S extends RoomState, Identity>(
  module: PresencePorts<S, Identity>['module'],
  connections: Map<string, RoomConnection>,
  ports: Pick<
    PresencePorts<S, Identity>,
    'state' | 'roster' | 'now' | 'inject'
  > & {
    readonly missing: () => boolean;
    readonly enqueue: (work: () => Promise<void>) => Promise<void>;
  }
): RoomPresenceSync<S, Identity> {
  return new RoomPresenceSync<S, Identity>({
    module,
    connections,
    state: ports.state,
    roster: ports.roster,
    now: ports.now,
    identity: ROOM_PRESENCE_IDENTITY,
    enqueue: (work) =>
      ports.enqueue(async () => {
        if (!ports.missing()) await work();
      }),
    inject: ports.inject,
  });
}

export function authorityActorIds(
  connections: ReadonlyMap<string, RoomConnection>
): readonly string[] {
  return [...connections.values()]
    .filter((connection) => connection.view.mode === 'authority')
    .map((connection) => connection.actor.id);
}

function noop(): void {}

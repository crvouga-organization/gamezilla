import { assert } from '@platform/assert-shared/singleton';
import {
  NO_GRANTS,
  type RoomConnection,
} from '@platform/room-shared/room-server-types';
import type { RoomServiceReceipt } from '@platform/room-shared/room-service';
import type {
  RoomActor,
  RoomCommandPayload,
  RoomState,
} from '@platform/room-shared/types';
import { changedPresence } from './room-server-connections';
import type { RoomDispatch } from './room-server-dispatch';

export type PresencePorts<S extends RoomState, Identity> = {
  readonly module: Pick<
    RoomDispatch<S, Identity>['connections'],
    'knowsItsPeople' | 'presenceCommand' | 'presentActor'
  >;
  readonly state: () => S;
  readonly authorities?: () => readonly string[];
  readonly roster: () => readonly RoomActor[];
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

export class RoomPresenceSync<S extends RoomState, Identity> {
  private key = NOBODY;
  private isOwed = false;
  private seq = 0;

  constructor(private readonly ports: PresencePorts<S, Identity>) {}

  note(): void {
    if (this.ports.module.presenceCommand === undefined) return;
    this.ports.enqueue(() => this.sync()).catch(noop);
  }

  noteIfOwed(): void {
    if (this.isOwed) this.note();
  }

  startOver(): void {
    assert.string(this.key, 'a room remembers who was here');
    this.key = NOBODY;
    this.note();
  }

  private async sync(): Promise<void> {
    assert.nonNegativeInteger(
      this.seq,
      'presence sync sequence must be a nonnegative integer'
    );
    const { knowsItsPeople, presentActor } = this.ports.module;
    this.isOwed = knowsItsPeople?.(this.ports.state()) === false;
    if (this.isOwed) return;
    const connected = this.ports.roster();
    const roster =
      presentActor === undefined ? connected : connected.filter(presentActor);
    const change = changedPresence(this.key, roster);
    if (change === null) return;
    const payload = this.ports.module.presenceCommand?.(
      this.ports.state(),
      change.present,
      roster,
      this.ports.authorities?.()
    );
    if (payload === null || payload === undefined) {
      this.key = change.key;
      return;
    }
    this.seq += 1;
    await this.ports.inject(
      {
        id: `presence:${String(this.ports.now())}:${String(this.seq)}`,
        payload,
        identity: this.ports.identity,
      },
      NO_GRANTS
    );
    this.key = change.key;
  }
}

export function authorityActorIds(
  connections: ReadonlyMap<string, RoomConnection>
): readonly string[] {
  return [...connections.values()]
    .filter((connection) => connection.view.mode === 'authority')
    .map((connection) => connection.actor.id);
}

function noop(): void {}

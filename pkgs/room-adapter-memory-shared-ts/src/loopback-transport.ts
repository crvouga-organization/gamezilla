import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { exceedsClientFrameLimit } from '@pkgs/room-root-shared-ts/bounds';
import type {
  RoomAttachment,
  RoomPeer,
} from '@pkgs/room-root-shared-ts/room-server-types';
import { isReservedRoomIdentity } from '@pkgs/room-root-shared-ts/service-identity';
import type {
  ClientTransport,
  ClientTransportHandlers,
} from '@pkgs/room-root-shared-ts/transport';
export type LoopbackRoomHost = { attach(attachment: RoomAttachment): RoomPeer };

export type LoopbackRoomTransportArgs = {
  readonly server: LoopbackRoomHost;
  readonly connectionId: string;
  readonly identity: string;
  readonly clientId: string;
  readonly grants?: readonly string[];
};

const FLUSH_ROUND_LIMIT = 1000;

export class LoopbackRoomTransport implements ClientTransport {
  private readonly handlers = new Set<(raw: unknown) => void>();
  private readonly handlerSets: ClientTransportHandlers[] = [];
  private sendChain: Promise<void> = Promise.resolve();
  private peer: RoomPeer | null = null;
  opened = false;

  private readonly server: LoopbackRoomHost;
  private readonly connectionId: string;
  private readonly identity: string;
  private readonly clientId: string;
  private readonly grants: readonly string[];

  constructor(args: LoopbackRoomTransportArgs) {
    assert.defined(args.server, 'loopback transport requires server');
    assert.nonEmptyString(
      args.connectionId,
      'loopback transport requires connection id'
    );
    assert.string(args.identity, 'loopback transport requires identity');
    assert.string(args.clientId, 'loopback transport requires client id');
    this.server = args.server;
    this.connectionId = args.connectionId;
    this.identity = args.identity;
    this.clientId = args.clientId;
    this.grants = args.grants ?? [];
  }

  get isConnected(): boolean {
    return this.opened;
  }

  connect(): Promise<void> {
    return new Promise<void>((resolve) => {
      assert.defined(this.server, 'loopback transport requires server');
      if (isReservedRoomIdentity(this.identity)) {
        throw new Error('identity is reserved for the room itself');
      }
      this.peer ??= this.server.attach({
        id: this.connectionId,
        send: (msg) => this.deliverToClient(msg),
        actor: { id: this.identity, clientId: this.clientId },
        grants: this.grants,
      });
      this.opened = true;
      for (const h of this.handlerSets) {
        h.onOpen?.();
      }

      resolve();
    });
  }

  sendJson(payload: unknown): void {
    assert.defined(this.sendChain, 'loopback transport send chain missing');
    const raw = JSON.stringify(payload);
    if (typeof raw !== 'string') return;
    if (exceedsClientFrameLimit(raw)) {
      this.closeFromServer();
      return;
    }
    const peer = this.peer;
    const wire: unknown = JSON.parse(raw);
    this.sendChain = this.sendChain
      .catch(() => undefined)
      .then(() => peer?.receive(wire))
      .catch((err: unknown) => {
        for (const h of this.handlerSets) {
          h.onError?.(err instanceof Error ? err : new Error(String(err)));
        }
      });
  }

  async flush(): Promise<void> {
    for (let round = 0; round < FLUSH_ROUND_LIMIT; round++) {
      const chain = this.sendChain;
      await chain;
      if (chain === this.sendChain) return;
    }
    throw new RangeError(
      `flush did not settle within ${FLUSH_ROUND_LIMIT} send rounds`
    );
  }

  deliverToClient(payload: unknown): void {
    const raw = JSON.stringify(payload);
    const wire: unknown = typeof raw === 'string' ? JSON.parse(raw) : payload;
    for (const h of this.handlers) {
      h(wire);
    }
  }

  subscribe(handler: (raw: unknown) => void): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  onHandlers(h: ClientTransportHandlers): () => void {
    this.handlerSets.push(h);
    return () => {
      const i = this.handlerSets.indexOf(h);
      if (i >= 0) this.handlerSets.splice(i, 1);
    };
  }

  closeFromServer(): void {
    assert.defined(this.handlerSets, 'loopback transport handler sets missing');
    if (!this.peer) return;
    const peer = this.peer;
    this.peer = null;
    this.opened = false;
    peer.close();
    for (const h of [...this.handlerSets]) h.onClose?.();
  }

  private isDisconnected(): boolean {
    return this.peer === null && !this.opened;
  }

  destroy(): void {
    this.peer?.close();
    this.peer = null;
    this.handlers.clear();
    this.handlerSets.length = 0;
    this.opened = false;
    assert.ok(
      this.isDisconnected(),
      'destroyed loopback transport must be disconnected'
    );
  }
}

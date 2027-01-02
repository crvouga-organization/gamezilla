import { assert } from '@platform/assert-shared/singleton';
import { isMessageEnvelope } from '@platform/message-shared/message';
import type {
  DirectPlayAckEnvelope,
  DirectPlayMoveEnvelope,
} from './direct-play-phase';
import type { DirectPlayLedger } from './peer-ledger';
import type { ClientTransport } from './transport';
import {
  emitTamperRefusal,
  type LogEntry,
  type RoomActor,
  type RoomCommandPayload,
  type RoomEvent,
  type RoomModule,
  type RoomState,
  type RoomTamperSink,
} from './types';
import { ROOM_WIRE_KIND, WIRE_VERSION, type WireCommand } from './wire';

export type DirectPlayRoomModule = Pick<
  RoomModule<RoomState, RoomCommandPayload, RoomEvent, string>,
  'initial' | 'decide' | 'reduce'
>;

export class DirectChannelSession {
  private serverSeq = 0;
  private serverState: RoomState;
  private directState: RoomState;
  private directSeq = 0;

  constructor(
    private readonly module: DirectPlayRoomModule,
    private readonly topic: string,
    private readonly actor: RoomActor,
    private readonly onTamper: RoomTamperSink | undefined
  ) {
    assert.defined(module, 'DirectChannelSession requires module');
    assert.nonEmptyString(topic, 'DirectChannelSession requires topic');
    this.serverState = module.initial();
    this.directState = this.serverState;
  }

  foldServerEntries(
    fromSeq: number,
    entries: readonly LogEntry[],
    channelOpen: boolean
  ): void {
    assert.nonNegativeInteger(fromSeq, 'foldServerEntries requires fromSeq');
    if (fromSeq === 0 && this.serverSeq > 0) {
      this.serverState = this.module.initial();
      this.serverSeq = 0;
    }
    for (const entry of entries) {
      if (entry.seq === this.serverSeq + 1) {
        this.serverState = this.module.reduce(this.serverState, entry.event);
        this.serverSeq = entry.seq;
      }
    }
    if (!channelOpen) this.resetDirectToServer();
  }

  resetDirectToServer(): void {
    assert.nonNegativeInteger(this.serverSeq, 'serverSeq must be non-negative');
    this.directState = this.serverState;
    this.directSeq = this.serverSeq;
  }

  executeLocalCommand(args: {
    readonly command: WireCommand;
    readonly ledger: DirectPlayLedger;
    readonly sendPeer: (envelope: DirectPlayMoveEnvelope) => boolean;
    readonly emitClient: (frame: unknown) => void;
    readonly onHandoff: (reason: 'tamper_detected' | 'channel_closed') => void;
  }): void {
    const { command, ledger, sendPeer, emitClient, onHandoff } = args;
    if (!isMessageEnvelope(command.payload)) {
      onHandoff('tamper_detected');
      return;
    }
    const decision = this.module.decide(
      this.directState,
      {
        id: command.id,
        ts: command.ts,
        payload: command.payload,
        clientId: this.actor.clientId,
      },
      this.actor.id
    );
    if (!decision.ok) {
      emitClient({
        v: WIRE_VERSION,
        kind: ROOM_WIRE_KIND.rejected,
        commandId: command.id,
        error: decision.error,
      });
      return;
    }
    const envelope = ledger.createLocalMove({
      commandId: command.id,
      actor: this.actor,
      ts: command.ts,
      payload: command.payload,
    });
    if (envelope === null || !sendPeer(envelope)) {
      onHandoff('channel_closed');
      return;
    }
    const entries = this.applyEvents(decision.events, this.actor, command.ts);
    emitClient({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.committed,
      commandId: command.id,
      entries,
    });
  }

  applyRemoteMove(args: {
    readonly envelope: DirectPlayMoveEnvelope;
    readonly emitClient: (frame: unknown) => void;
    readonly sendAck: (ack: DirectPlayAckEnvelope) => void;
    readonly onTamperHandoff: () => void;
  }): boolean {
    const { envelope, emitClient, sendAck, onTamperHandoff } = args;
    const decision = this.module.decide(
      this.directState,
      {
        id: envelope.commandId,
        ts: envelope.ts,
        payload: envelope.payload,
        clientId: envelope.clientId,
      },
      envelope.actorId
    );
    if (!decision.ok) {
      emitTamperRefusal(
        {
          code: 'direct_play_tamper',
          layer: 'direct-play',
          reason: 'remote direct-play move failed deterministic rule check',
        },
        this.onTamper
      );
      onTamperHandoff();
      return false;
    }
    const entries = this.applyEvents(
      decision.events,
      { id: envelope.actorId, clientId: envelope.clientId },
      envelope.ts
    );
    emitClient({ v: WIRE_VERSION, kind: ROOM_WIRE_KIND.committed, entries });
    sendAck({
      v: 1,
      kind: 'direct-play/ack',
      topic: this.topic,
      seq: envelope.seq,
      entryHash: envelope.entryHash,
      commandId: envelope.commandId,
      actorId: this.actor.id,
    });
    return true;
  }

  verifyPeerAck(
    msg: DirectPlayAckEnvelope,
    ledger: DirectPlayLedger,
    onEquivocation: () => void
  ): void {
    const accepted = ledger
      .snapshotForServerHandoff()
      .find((entry) => entry.seq === msg.seq);
    if (accepted !== undefined && accepted.entryHash !== msg.entryHash) {
      emitTamperRefusal(
        {
          code: 'direct_play_equivocation',
          layer: 'direct-play',
          reason: 'peer acknowledged conflicting entry hash',
        },
        this.onTamper
      );
      onEquivocation();
    }
  }

  replayOwnMoves(
    ledger: DirectPlayLedger,
    serverTransport: ClientTransport
  ): void {
    for (const envelope of ledger.snapshotForServerHandoff()) {
      if (envelope.actorId !== this.actor.id) continue;
      serverTransport.sendJson({
        v: WIRE_VERSION,
        kind: ROOM_WIRE_KIND.command,
        id: envelope.commandId,
        ts: envelope.ts,
        payload: envelope.payload,
      });
    }
    if (serverTransport.isConnected) {
      serverTransport.sendJson({
        v: WIRE_VERSION,
        kind: ROOM_WIRE_KIND.sync,
        fromSeq: 0,
      });
    }
  }

  private applyEvents(
    events: readonly RoomEvent[],
    actor: RoomActor,
    ts: number
  ): LogEntry<RoomEvent>[] {
    assert.nonNegativeInteger(this.directSeq, 'directSeq must be non-negative');
    const entries: LogEntry<RoomEvent>[] = [];
    for (const event of events) {
      this.directSeq += 1;
      this.directState = this.module.reduce(this.directState, event);
      entries.push({ seq: this.directSeq, event, actor, ts });
    }
    return entries;
  }
}

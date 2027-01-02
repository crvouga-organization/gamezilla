import { assert } from '@platform/assert-shared/singleton';
import { createReminder, type Reminder } from '@platform/clock-shared/reminder';
import type { Clock, Timers } from '@platform/clock-shared/types';
import type { CreateId } from '@platform/uuid-shared/create-id';
import {
  DirectChannelSession,
  type DirectPlayRoomModule,
} from './channel-session';
import {
  type DirectPlayHandoffReason,
  type DirectPlayMoveEnvelope,
  type DirectPlayPeerLink,
  type DirectPlayPeerLinkFactory,
  type DirectPlayPhase,
  type DirectPlayPhaseTransition,
  type DirectPlaySignalPayload,
  isDirectPlaySignalPayload,
  narrowDirectPlaySignal,
  parseDirectPlaySignalPayload,
} from './direct-play-phase';
import {
  buildDirectTransportWrapper,
  commandsInClientFrame,
  createManagedPeerLink,
  directSignalWireFrame,
  emitDirectTamper,
  handoffSignalPayload,
  notifyServerHandoff,
  sanitizeDirectSignal,
  serverFallbackMode,
} from './handoff-frames';
import { newCommandId } from './ids';
import { DirectPlayLedger, parseDirectPlayWireMessage } from './peer-ledger';
import {
  type EffectiveIcePolicy,
  type EffectiveRoomMode,
  type RoomModeConfig,
  resolveEffectiveRoomMode,
} from './room-mode';
import type { ClientTransport } from './transport';
import type { RoomActor, RoomTamperSink } from './types';
import {
  parseClientToServerWire,
  parseServerToClientWire,
  ROOM_WIRE_KIND,
  WIRE_VERSION,
} from './wire';

export const DEFAULT_DIRECT_PLAY_ICE_TIMEOUT_MS = 5_000;

export type { DirectPlayRoomModule } from './channel-session';

export type DirectPlayTransportArgs = {
  readonly serverTransport: ClientTransport;
  readonly mode: RoomModeConfig;
  readonly topic: string;
  readonly actor: RoomActor;
  readonly module: DirectPlayRoomModule;
  readonly clock: Pick<Clock, 'now'>;
  readonly timers: Timers;
  readonly createId: CreateId;
  readonly peerLinkFactory?: DirectPlayPeerLinkFactory;
  readonly iceTimeoutMs?: number;
  readonly allowRelayFallback?: boolean;
  readonly allowedTurnHosts?: readonly string[];
  readonly onTamper?: RoomTamperSink;
  readonly onPhaseChange?: (transition: DirectPlayPhaseTransition) => void;
};

class DirectPlayController {
  private readonly effective: EffectiveRoomMode;
  private readonly ledger: DirectPlayLedger;
  private readonly session: DirectChannelSession;
  private readonly iceReminder: Reminder;
  private readonly iceTimeoutMs: number;
  private readonly allowRelayFallback: boolean;
  private readonly subscribers = new Set<(raw: unknown) => void>();
  private readonly unsubServerMessages: () => void;
  private readonly unsubServerHandlers: () => void;

  private peerLink: DirectPlayPeerLink | null = null;
  private remotePeer: RoomActor | null = null;
  private channelOpen = false;
  private destroyed = false;

  constructor(private readonly args: DirectPlayTransportArgs) {
    assert.defined(args.serverTransport, 'direct-play needs serverTransport');
    assert.defined(args.mode, 'direct-play requires RoomModeConfig');
    assert.nonEmptyString(args.topic, 'direct-play requires topic');
    assert.nonEmptyString(args.actor.id, 'direct-play requires actor.id');
    assert.nonEmptyString(args.actor.clientId, 'direct-play needs clientId');
    this.effective = resolveEffectiveRoomMode(args.mode);
    const effectiveMode =
      args.peerLinkFactory === undefined && this.effective.directPlayAllowed
        ? serverFallbackMode(this.effective)
        : this.effective;
    this.ledger = new DirectPlayLedger({
      topic: args.topic,
      effectiveMode,
      ...(args.onTamper === undefined ? {} : { onTamper: args.onTamper }),
    });
    this.session = new DirectChannelSession(
      args.module,
      args.topic,
      args.actor,
      args.onTamper
    );
    this.iceTimeoutMs = args.iceTimeoutMs ?? DEFAULT_DIRECT_PLAY_ICE_TIMEOUT_MS;
    this.allowRelayFallback = args.allowRelayFallback ?? true;
    this.iceReminder = createReminder(args.timers, () => {
      if (!this.destroyed && this.ledger.isDirectActive && !this.channelOpen) {
        this.onIceTimeout();
      }
    });
    this.unsubServerMessages = args.serverTransport.subscribe((raw) => {
      this.onServerMessage(raw);
    });
    this.unsubServerHandlers = args.serverTransport.onHandlers({
      onClose: () => {
        if (this.ledger.isDirectActive) {
          this.handoffToServer('peer_disconnected', false);
        }
      },
    });
  }

  private currentIcePolicy(): EffectiveIcePolicy {
    if (!this.ledger.isDirectActive) return 'none';
    if (this.ledger.phase === 'relayed') return 'relay';
    return this.effective.iceTransportPolicy;
  }

  subscribe(handler: (raw: unknown) => void): () => void {
    this.subscribers.add(handler);
    return () => {
      this.subscribers.delete(handler);
    };
  }

  sendJson(raw: unknown): void {
    if (this.destroyed) return;
    const commands = commandsInClientFrame(parseClientToServerWire(raw));
    const directReady =
      commands !== null &&
      this.ledger.isDirectActive &&
      this.channelOpen &&
      this.peerLink?.isOpen === true;
    if (!directReady || commands === null) {
      this.args.serverTransport.sendJson(raw);
      return;
    }
    for (const command of commands) {
      if (!this.ledger.isDirectActive || !this.channelOpen) {
        this.args.serverTransport.sendJson({
          v: WIRE_VERSION,
          kind: ROOM_WIRE_KIND.command,
          ...command,
        });
        continue;
      }
      this.session.executeLocalCommand({
        command,
        ledger: this.ledger,
        sendPeer: (env) => this.peerLink?.send(env) === true,
        emitClient: (frame) => this.emitToClient(frame),
        onHandoff: (reason) => this.handoffToServer(reason, true),
      });
    }
  }

  destroy(): void {
    assert.defined(this.args.serverTransport, 'destroy needs serverTransport');
    if (this.destroyed) return;
    this.destroyed = true;
    this.iceReminder.clear();
    this.teardownPeerLink();
    this.unsubServerMessages();
    this.unsubServerHandlers();
    this.subscribers.clear();
    this.args.serverTransport.destroy();
  }

  private emitToClient(frame: unknown): void {
    for (const subscriber of [...this.subscribers]) {
      if (this.subscribers.has(subscriber)) subscriber(frame);
    }
  }

  private sendDirectSignal(payload: DirectPlaySignalPayload): void {
    if (this.destroyed || !this.args.serverTransport.isConnected) return;
    this.args.serverTransport.sendJson(
      directSignalWireFrame({
        id: newCommandId(this.args.createId),
        ts: this.args.clock.now(),
        payload,
      })
    );
  }

  private onServerMessage(raw: unknown): void {
    if (this.destroyed) return;
    const msg = parseServerToClientWire(raw);
    if (msg === null) {
      this.emitToClient(raw);
      return;
    }
    if (
      msg.kind === ROOM_WIRE_KIND.signal &&
      isDirectPlaySignalPayload(msg.payload)
    ) {
      this.onInboundDirectSignal(msg.payload);
      return;
    }
    if (msg.kind === ROOM_WIRE_KIND.welcome) {
      this.session.foldServerEntries(
        msg.fromSeq,
        msg.entries,
        this.channelOpen
      );
    } else if (msg.kind === ROOM_WIRE_KIND.committed) {
      this.session.foldServerEntries(1, msg.entries, this.channelOpen);
    } else if (msg.kind === ROOM_WIRE_KIND.roster) {
      this.onRoster(msg.clients);
    }
    this.emitToClient(raw);
  }

  private onRoster(clients: readonly RoomActor[]): void {
    assert.array(clients, 'onRoster requires roster array');
    const other =
      clients.find((c) => c.clientId !== this.args.actor.clientId) ?? null;
    if (other === null) {
      if (
        this.channelOpen &&
        this.remotePeer !== null &&
        this.ledger.isDirectActive
      ) {
        this.handoffToServer('peer_disconnected', true);
      }
      if (this.channelOpen) this.remotePeer = null;
      return;
    }
    this.remotePeer = other;
    if (!this.ledger.isDirectActive || this.peerLink !== null) return;
    const initiate = this.args.actor.clientId < other.clientId;
    if (this.currentIcePolicy() === 'relay') this.openRelayLink(initiate);
    else this.openDirectLink(initiate);
  }

  private markChannelOpen(): void {
    assert.ok(this.ledger.isDirectActive, 'channel opens only in direct play');
    this.iceReminder.clear();
    this.channelOpen = true;
    this.session.resetDirectToServer();
  }

  private openDirectLink(initiateOffer: boolean): void {
    assert.ok(this.ledger.phase === 'direct', 'openDirectLink needs direct');
    const factory = this.args.peerLinkFactory;
    if (factory === undefined) return;
    this.teardownPeerLink();
    const link = createManagedPeerLink({
      factory,
      policy: 'all',
      isActive: (l) =>
        !this.destroyed && this.peerLink === l && this.ledger.isDirectActive,
      onSignal: (s) => this.onOutboundPeerSignal(s),
      onOpen: () => this.markChannelOpen(),
      onClose: () => this.handoffToServer('channel_closed', true),
      onMessage: (raw) =>
        this.onPeerMessage(raw, (to) => this.onInboundHandoff(to)),
      onIceFailure: (reason) => {
        if (this.allowRelayFallback && reason !== 'peer_disconnected') {
          this.stepToRelayed(reason, true);
        } else {
          this.handoffToServer(reason, true);
        }
      },
    });
    this.activateLink(link, initiateOffer, () => {
      if (this.allowRelayFallback) this.stepToRelayed('ice_failed', true);
      else this.handoffToServer('ice_failed', true);
    });
  }

  private openRelayLink(initiateOffer: boolean): void {
    assert.ok(this.ledger.phase === 'relayed', 'openRelayLink needs relayed');
    const factory = this.args.peerLinkFactory;
    if (factory === undefined) return;
    this.teardownPeerLink();
    const link = createManagedPeerLink({
      factory,
      policy: 'relay',
      isActive: (l) =>
        !this.destroyed && this.peerLink === l && this.ledger.isDirectActive,
      onSignal: (s) => this.onOutboundPeerSignal(s),
      onOpen: () => this.markChannelOpen(),
      onClose: () => this.handoffToServer('channel_closed', true),
      onMessage: (raw) =>
        this.onPeerMessage(raw, () =>
          this.handoffToServer('peer_requested_handoff', false)
        ),
      onIceFailure: (reason) => this.handoffToServer(reason, true),
    });
    this.activateLink(link, initiateOffer, () => {
      this.handoffToServer('ice_failed', true);
    });
  }

  private activateLink(
    link: DirectPlayPeerLink,
    initiateOffer: boolean,
    onOfferError: () => void
  ): void {
    assert.defined(link, 'activateLink requires a peer link');
    this.peerLink = link;
    this.iceReminder.setIn(this.iceTimeoutMs);
    if (!initiateOffer) return;
    void link.startOffer().catch(() => {
      if (this.peerLink === link && this.ledger.isDirectActive) onOfferError();
    });
  }

  private onIceTimeout(): void {
    if (this.ledger.phase === 'direct' && this.allowRelayFallback) {
      this.stepToRelayed('ice_timeout', true);
      return;
    }
    this.handoffToServer('ice_timeout', true);
  }

  private onOutboundPeerSignal(signal: DirectPlaySignalPayload): void {
    const policy = this.currentIcePolicy();
    if (policy === 'none') return;
    const sanitized = sanitizeDirectSignal({
      signal,
      policy,
      allowedTurnHosts: this.args.allowedTurnHosts,
      remoteClientId: this.remotePeer?.clientId,
      onTamper: this.args.onTamper,
    });
    if (sanitized !== null) this.sendDirectSignal(sanitized);
  }

  private onInboundDirectSignal(rawPayload: unknown): void {
    const signal = parseDirectPlaySignalPayload(rawPayload);
    if (signal === null) return;
    const narrowed = narrowDirectPlaySignal(signal);
    if (narrowed.kind === 'handoff') {
      this.onInboundHandoff(narrowed.signal.payload.toPhase);
      return;
    }
    const policy = this.currentIcePolicy();
    if (policy === 'none') {
      emitDirectTamper(
        'direct_play_downgrade_blocked',
        'ignored direct-play signaling while in server phase',
        this.args.onTamper
      );
      return;
    }
    const sanitized = sanitizeDirectSignal({
      signal,
      policy,
      allowedTurnHosts: this.args.allowedTurnHosts,
      remoteClientId: this.remotePeer?.clientId,
      onTamper: this.args.onTamper,
    });
    if (sanitized === null) return;
    if (this.peerLink === null && this.ledger.isDirectActive) {
      if (policy === 'relay') this.openRelayLink(false);
      else this.openDirectLink(false);
    }
    const link = this.peerLink;
    if (link === null) return;
    void link.acceptSignal(sanitized).catch(() => {
      if (this.peerLink === link && this.ledger.isDirectActive) {
        this.handoffToServer('ice_failed', true);
      }
    });
  }

  private onInboundHandoff(toPhase: 'relayed' | 'server'): void {
    if (toPhase === 'server') {
      this.handoffToServer('peer_requested_handoff', false);
    } else if (this.ledger.phase === 'direct') {
      this.stepToRelayed('peer_requested_handoff', false);
    }
  }

  private onPeerMessage(
    raw: unknown,
    onHandoff: (toPhase: 'relayed' | 'server') => void
  ): void {
    const msg = parseDirectPlayWireMessage(raw);
    if (msg === null || msg.topic !== this.args.topic) {
      emitDirectTamper(
        'direct_play_tamper',
        msg === null
          ? 'malformed direct-play data channel frame'
          : 'cross-room direct-play frame rejected',
        this.args.onTamper
      );
      this.handoffToServer('tamper_detected', true);
      return;
    }
    if (msg.kind === 'direct-play/handoff') {
      onHandoff(msg.toPhase);
      return;
    }
    if (msg.kind === 'direct-play/ack') {
      this.session.verifyPeerAck(msg, this.ledger, () =>
        this.handoffToServer('equivocation_detected', true)
      );
      return;
    }
    this.ingestPeerMove(msg);
  }

  private ingestPeerMove(msg: DirectPlayMoveEnvelope): void {
    const result = this.ledger.ingest(msg);
    if (result.status === 'handoff_required') {
      const transition = this.ledger.history.at(-1);
      if (transition !== undefined) this.args.onPhaseChange?.(transition);
      this.completeServerHandoff(result.reason, true);
      return;
    }
    if (result.status !== 'accepted') return;
    for (const envelope of result.applied) {
      const applied = this.session.applyRemoteMove({
        envelope,
        emitClient: (frame) => this.emitToClient(frame),
        sendAck: (ack) => {
          this.peerLink?.send(ack);
        },
        onTamperHandoff: () => this.handoffToServer('tamper_detected', true),
      });
      if (!applied) return;
    }
  }

  private stepToRelayed(
    reason: DirectPlayHandoffReason,
    notifyPeer: boolean
  ): void {
    assert.nonEmptyString(reason, 'stepToRelayed requires a reason');
    const from = this.ledger.phase;
    if (!this.ledger.transitionTo('relayed', reason)) return;
    this.args.onPhaseChange?.({ from, to: 'relayed', reason });
    this.channelOpen = false;
    this.iceReminder.clear();
    this.teardownPeerLink();
    if (notifyPeer) {
      this.sendDirectSignal(
        handoffSignalPayload({
          toPhase: 'relayed',
          reason,
          tipSeq: this.ledger.sequence,
          tipHash: this.ledger.headHash,
        })
      );
    }
    if (this.remotePeer !== null) {
      this.openRelayLink(this.args.actor.clientId < this.remotePeer.clientId);
    }
  }

  private handoffToServer(
    reason: DirectPlayHandoffReason,
    notifyPeer: boolean
  ): void {
    const from = this.ledger.phase;
    if (!this.ledger.transitionTo('server', reason)) return;
    this.args.onPhaseChange?.({ from, to: 'server', reason });
    this.completeServerHandoff(reason, notifyPeer);
  }

  private completeServerHandoff(
    reason: DirectPlayHandoffReason,
    notifyPeer: boolean
  ): void {
    assert.ok(
      this.ledger.phase === 'server' || this.ledger.phase === 'settled',
      'completeServerHandoff requires server or settled phase'
    );
    const from: DirectPlayPhase =
      this.ledger.history.at(-1)?.from ?? this.ledger.phase;
    this.channelOpen = false;
    this.iceReminder.clear();
    if (notifyPeer) {
      notifyServerHandoff({
        topic: this.args.topic,
        fromPhase: from,
        reason,
        tipSeq: this.ledger.sequence,
        tipHash: this.ledger.headHash,
        peerLink: this.peerLink,
        sendSignal: (p) => this.sendDirectSignal(p),
        teardown: () => this.teardownPeerLink(),
      });
    } else {
      this.teardownPeerLink();
    }
    this.session.replayOwnMoves(this.ledger, this.args.serverTransport);
  }

  private teardownPeerLink(): void {
    assert.defined(this.ledger, 'teardownPeerLink requires ledger');
    const link = this.peerLink;
    this.peerLink = null;
    this.channelOpen = false;
    link?.close();
  }
}

export function createDirectPlayTransport(
  args: DirectPlayTransportArgs
): ClientTransport {
  const controller = new DirectPlayController(args);
  return buildDirectTransportWrapper({
    serverTransport: args.serverTransport,
    sendJson: (payload) => controller.sendJson(payload),
    subscribe: (handler) => controller.subscribe(handler),
    destroy: () => controller.destroy(),
  });
}

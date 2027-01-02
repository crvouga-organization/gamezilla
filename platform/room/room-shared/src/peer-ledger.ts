import { assert } from '@platform/assert-shared/singleton';
import {
  isMessageEnvelope,
  isPlainRecord,
} from '@platform/message-shared/message';
import {
  type DirectPlayAckEnvelope,
  type DirectPlayHandoffEnvelope,
  type DirectPlayHandoffReason,
  type DirectPlayMoveEnvelope,
  type DirectPlayPhase,
  type DirectPlayPhaseTransition,
  type DirectPlayWireMessage,
  initialDirectPlayPhase,
  isHandoffReason,
  stepDirectPlayPhase,
} from './direct-play-phase';
import { canonicalRoomJson, fnv1a64Hex } from './hash-room-state';
import type { EffectiveRoomMode } from './room-mode';
import { isReservedRoomIdentity } from './service-identity';
import {
  emitTamperRefusal,
  type RoomActor,
  type RoomCommandPayload,
  type RoomTamperSink,
} from './types';
import { isClientCommandId } from './wire';

export const DIRECT_PLAY_GENESIS_HASH = '0000000000000000' as const;
export const MAX_DIRECT_PLAY_REORDER_WINDOW = 16 as const;

export function computeDirectPlayEntryHash(fields: {
  readonly topic: string;
  readonly seq: number;
  readonly prevHash: string;
  readonly commandId: string;
  readonly actorId: string;
  readonly clientId: string;
  readonly payload: RoomCommandPayload;
}): string {
  assert.nonEmptyString(fields.topic, 'direct-play hash requires topic');
  assert.positiveInteger(fields.seq, 'direct-play hash requires positive seq');
  assert.nonEmptyString(fields.prevHash, 'direct-play hash requires prevHash');
  return fnv1a64Hex(
    canonicalRoomJson({
      topic: fields.topic,
      seq: fields.seq,
      prevHash: fields.prevHash,
      commandId: fields.commandId,
      actorId: fields.actorId,
      clientId: fields.clientId,
      payload: fields.payload,
    })
  );
}

export function createDirectPlayMoveEnvelope(args: {
  readonly topic: string;
  readonly seq: number;
  readonly prevHash: string;
  readonly commandId: string;
  readonly actor: RoomActor;
  readonly ts: number;
  readonly payload: RoomCommandPayload;
}): DirectPlayMoveEnvelope {
  assert.nonEmptyString(args.topic, 'direct-play move requires topic');
  assert.positiveInteger(args.seq, 'direct-play move requires positive seq');
  assert.ok(
    isClientCommandId(args.commandId),
    'direct-play move requires valid client commandId'
  );
  assert.ok(
    !isReservedRoomIdentity(args.actor.id),
    'direct-play move cannot use reserved actor identity'
  );
  const entryHash = computeDirectPlayEntryHash({
    topic: args.topic,
    seq: args.seq,
    prevHash: args.prevHash,
    commandId: args.commandId,
    actorId: args.actor.id,
    clientId: args.actor.clientId,
    payload: args.payload,
  });
  return {
    v: 1,
    kind: 'direct-play/move',
    topic: args.topic,
    seq: args.seq,
    prevHash: args.prevHash,
    entryHash,
    commandId: args.commandId,
    actorId: args.actor.id,
    clientId: args.actor.clientId,
    ts: args.ts,
    payload: args.payload,
  };
}

function isNonEmptyText(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isPositiveSafeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isNonNegSafeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isDirectPlayPhase(value: unknown): value is DirectPlayPhase {
  return (
    value === 'direct' ||
    value === 'relayed' ||
    value === 'server' ||
    value === 'settled'
  );
}

function parseMoveMeta(raw: Record<string, unknown>): {
  readonly seq: number;
  readonly prevHash: string;
  readonly entryHash: string;
  readonly commandId: string;
} | null {
  const seq = raw['seq'];
  const prevHash = raw['prevHash'];
  const entryHash = raw['entryHash'];
  const commandId = raw['commandId'];
  if (!isPositiveSafeInt(seq) || !isNonEmptyText(prevHash)) return null;
  if (!isNonEmptyText(entryHash) || !isNonEmptyText(commandId)) return null;
  if (!isClientCommandId(commandId)) return null;
  return { seq, prevHash, entryHash, commandId };
}

function parseMoveEnvelope(
  raw: Record<string, unknown>,
  topic: string
): DirectPlayMoveEnvelope | null {
  const meta = parseMoveMeta(raw);
  if (meta === null) return null;
  const actorId = raw['actorId'];
  const clientId = raw['clientId'];
  const ts = raw['ts'];
  const payload = raw['payload'];
  if (!isNonEmptyText(actorId) || !isNonEmptyText(clientId)) return null;
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return null;
  if (!isMessageEnvelope(payload)) return null;
  return {
    v: 1,
    kind: 'direct-play/move',
    topic,
    ...meta,
    actorId,
    clientId,
    ts,
    payload,
  };
}

function parseAckEnvelope(
  raw: Record<string, unknown>,
  topic: string
): DirectPlayAckEnvelope | null {
  const seq = raw['seq'];
  const entryHash = raw['entryHash'];
  const commandId = raw['commandId'];
  const actorId = raw['actorId'];
  if (!isPositiveSafeInt(seq) || !isNonEmptyText(entryHash)) return null;
  if (!isNonEmptyText(commandId) || !isClientCommandId(commandId)) return null;
  if (!isNonEmptyText(actorId)) return null;
  return {
    v: 1,
    kind: 'direct-play/ack',
    topic,
    seq,
    entryHash,
    commandId,
    actorId,
  };
}

function parseHandoffEnvelope(
  raw: Record<string, unknown>,
  topic: string
): DirectPlayHandoffEnvelope | null {
  const fromPhase = raw['fromPhase'];
  const toPhase = raw['toPhase'];
  const reason = raw['reason'];
  const tipSeq = raw['tipSeq'];
  const tipHash = raw['tipHash'];
  if (!isDirectPlayPhase(fromPhase)) return null;
  if (toPhase !== 'relayed' && toPhase !== 'server') return null;
  if (!isHandoffReason(reason) || !isNonNegSafeInt(tipSeq)) return null;
  if (!isNonEmptyText(tipHash)) return null;
  return {
    v: 1,
    kind: 'direct-play/handoff',
    topic,
    fromPhase,
    toPhase,
    reason,
    tipSeq,
    tipHash,
  };
}

export function parseDirectPlayWireMessage(
  raw: unknown
): DirectPlayWireMessage | null {
  if (!isPlainRecord(raw) || raw['v'] !== 1) return null;
  const topic = raw['topic'];
  if (!isNonEmptyText(topic)) return null;
  if (raw['kind'] === 'direct-play/move') return parseMoveEnvelope(raw, topic);
  if (raw['kind'] === 'direct-play/ack') return parseAckEnvelope(raw, topic);
  if (raw['kind'] === 'direct-play/handoff') {
    return parseHandoffEnvelope(raw, topic);
  }
  return null;
}

export type DirectPlayIngestResult =
  | {
      readonly status: 'accepted';
      readonly applied: readonly DirectPlayMoveEnvelope[];
    }
  | { readonly status: 'duplicate' }
  | { readonly status: 'buffered'; readonly seq: number }
  | {
      readonly status: 'handoff_required';
      readonly reason:
        | 'equivocation_detected'
        | 'tamper_detected'
        | 'dispute_desync';
    }
  | { readonly status: 'ignored_server_phase' };

export class DirectPlayLedger {
  private currentPhase: DirectPlayPhase;
  private readonly transitions: DirectPlayPhaseTransition[] = [];
  private readonly acceptedBySeq = new Map<number, DirectPlayMoveEnvelope>();
  private readonly acceptedByCommandId = new Map<
    string,
    DirectPlayMoveEnvelope
  >();
  private readonly bufferedBySeq = new Map<number, DirectPlayMoveEnvelope>();
  private tipSeq: number;
  private tipHash: string;
  private readonly topic: string;
  private readonly onTamper: RoomTamperSink | undefined;

  constructor(args: {
    readonly topic: string;
    readonly effectiveMode: EffectiveRoomMode;
    readonly baseSeq?: number;
    readonly baseHash?: string;
    readonly onTamper?: RoomTamperSink;
  }) {
    assert.nonEmptyString(args.topic, 'DirectPlayLedger requires topic');
    assert.defined(
      args.effectiveMode,
      'DirectPlayLedger requires effectiveMode'
    );
    const baseSeq = args.baseSeq ?? 0;
    assert.nonNegativeInteger(
      baseSeq,
      'DirectPlayLedger baseSeq must be a non-negative integer'
    );
    this.topic = args.topic;
    this.currentPhase = initialDirectPlayPhase(args.effectiveMode);
    this.tipSeq = baseSeq;
    this.tipHash = args.baseHash ?? DIRECT_PLAY_GENESIS_HASH;
    this.onTamper = args.onTamper;
  }

  get phase(): DirectPlayPhase {
    return this.currentPhase;
  }

  get sequence(): number {
    return this.tipSeq;
  }

  get headHash(): string {
    return this.tipHash;
  }

  get history(): readonly DirectPlayPhaseTransition[] {
    return this.transitions;
  }

  get isDirectActive(): boolean {
    return this.currentPhase === 'direct' || this.currentPhase === 'relayed';
  }

  transitionTo(
    target: DirectPlayPhase,
    reason: DirectPlayHandoffReason
  ): boolean {
    assert.nonEmptyString(reason, 'transitionTo requires a handoff reason');
    const stepped = stepDirectPlayPhase(this.currentPhase, target);
    if (stepped.status === 'same') return false;
    if (stepped.status === 'blocked') {
      emitTamperRefusal(
        {
          code: 'direct_play_downgrade_blocked',
          layer: 'direct-play',
          reason: `refused non-monotone transition ${this.currentPhase} -> ${target}`,
        },
        this.onTamper
      );
      return false;
    }
    this.transitions.push({ from: this.currentPhase, to: target, reason });
    this.currentPhase = target;
    if (target === 'server' || target === 'settled') {
      this.bufferedBySeq.clear();
    }
    return true;
  }

  createLocalMove(args: {
    readonly commandId: string;
    readonly actor: RoomActor;
    readonly ts: number;
    readonly payload: RoomCommandPayload;
  }): DirectPlayMoveEnvelope | null {
    if (!this.isDirectActive) return null;
    const existing = this.acceptedByCommandId.get(args.commandId);
    if (existing !== undefined) return existing;
    const envelope = createDirectPlayMoveEnvelope({
      topic: this.topic,
      seq: this.tipSeq + 1,
      prevHash: this.tipHash,
      commandId: args.commandId,
      actor: args.actor,
      ts: args.ts,
      payload: args.payload,
    });
    const result = this.ingest(envelope);
    assert.ok(
      result.status === 'accepted',
      'locally constructed direct-play move must chain cleanly'
    );
    return envelope;
  }

  ingest(envelope: DirectPlayMoveEnvelope): DirectPlayIngestResult {
    assert.defined(envelope, 'DirectPlayLedger.ingest requires an envelope');
    if (!this.isDirectActive) return { status: 'ignored_server_phase' };
    const tamperReason = this.validateEnvelope(envelope);
    if (tamperReason !== null) {
      return this.escalate(
        'tamper_detected',
        'direct_play_tamper',
        tamperReason
      );
    }
    const existingStatus = this.checkExisting(envelope);
    if (existingStatus !== null) return existingStatus;
    if (envelope.seq <= this.tipSeq) {
      return this.escalate(
        'dispute_desync',
        'direct_play_equivocation',
        'direct-play sequence behind ledger tip without matching accepted entry'
      );
    }
    if (envelope.seq > this.tipSeq + 1) {
      return this.bufferFuture(envelope);
    }
    return this.applyContiguous(envelope);
  }

  private checkExisting(
    envelope: DirectPlayMoveEnvelope
  ): DirectPlayIngestResult | null {
    const bySeq = this.acceptedBySeq.get(envelope.seq);
    if (bySeq !== undefined) {
      return bySeq.entryHash === envelope.entryHash
        ? { status: 'duplicate' }
        : this.escalate(
            'equivocation_detected',
            'direct_play_equivocation',
            'conflicting direct-play move hash at already accepted sequence'
          );
    }
    const byCmd = this.acceptedByCommandId.get(envelope.commandId);
    if (byCmd !== undefined) {
      return byCmd.entryHash === envelope.entryHash
        ? { status: 'duplicate' }
        : this.escalate(
            'equivocation_detected',
            'direct_play_equivocation',
            'conflicting direct-play move hash for same command id'
          );
    }
    return null;
  }

  private bufferFuture(
    envelope: DirectPlayMoveEnvelope
  ): DirectPlayIngestResult {
    assert.ok(
      envelope.seq > this.tipSeq + 1,
      'bufferFuture requires a future sequence'
    );
    if (envelope.seq - this.tipSeq > MAX_DIRECT_PLAY_REORDER_WINDOW) {
      return this.escalate(
        'dispute_desync',
        'direct_play_tamper',
        'direct-play sequence gap exceeded reorder window'
      );
    }
    const buffered = this.bufferedBySeq.get(envelope.seq);
    if (buffered !== undefined) {
      return buffered.entryHash === envelope.entryHash
        ? { status: 'duplicate' }
        : this.escalate(
            'equivocation_detected',
            'direct_play_equivocation',
            'conflicting buffered direct-play move hash at same future sequence'
          );
    }
    this.bufferedBySeq.set(envelope.seq, envelope);
    return { status: 'buffered', seq: envelope.seq };
  }

  private applyContiguous(
    first: DirectPlayMoveEnvelope
  ): DirectPlayIngestResult {
    assert.equals(
      first.seq,
      this.tipSeq + 1,
      'applyContiguous requires next contiguous seq'
    );
    const applied: DirectPlayMoveEnvelope[] = [];
    let current: DirectPlayMoveEnvelope | undefined = first;
    const maxSteps = MAX_DIRECT_PLAY_REORDER_WINDOW + 1;
    for (let step = 0; step < maxSteps; step += 1) {
      if (current === undefined) break;
      const stepError = this.tryCommitOne(current);
      if (stepError !== null) return stepError;
      applied.push(current);
      const next = this.bufferedBySeq.get(this.tipSeq + 1);
      if (next !== undefined) this.bufferedBySeq.delete(this.tipSeq + 1);
      current = next;
    }
    return { status: 'accepted', applied };
  }

  private tryCommitOne(
    envelope: DirectPlayMoveEnvelope
  ): DirectPlayIngestResult | null {
    assert.equals(
      envelope.seq,
      this.tipSeq + 1,
      'tryCommitOne requires contiguous sequence'
    );
    if (envelope.prevHash !== this.tipHash) {
      return this.escalate(
        'equivocation_detected',
        'direct_play_equivocation',
        'direct-play prevHash chain mismatch'
      );
    }
    const dupCmd = this.acceptedByCommandId.get(envelope.commandId);
    if (dupCmd !== undefined && dupCmd.entryHash !== envelope.entryHash) {
      return this.escalate(
        'equivocation_detected',
        'direct_play_equivocation',
        'buffered direct-play commandId conflict'
      );
    }
    this.acceptedBySeq.set(envelope.seq, envelope);
    this.acceptedByCommandId.set(envelope.commandId, envelope);
    this.tipSeq = envelope.seq;
    this.tipHash = envelope.entryHash;
    return null;
  }

  private validateEnvelope(envelope: DirectPlayMoveEnvelope): string | null {
    if (envelope.topic !== this.topic) return 'direct-play topic mismatch';
    if (!isPositiveSafeInt(envelope.seq)) {
      return 'direct-play sequence must be a positive safe integer';
    }
    if (!isClientCommandId(envelope.commandId)) {
      return 'direct-play command id violates client id namespace';
    }
    if (isReservedRoomIdentity(envelope.actorId)) {
      return 'direct-play actor cannot be a reserved room identity';
    }
    const expectedHash = computeDirectPlayEntryHash({
      topic: envelope.topic,
      seq: envelope.seq,
      prevHash: envelope.prevHash,
      commandId: envelope.commandId,
      actorId: envelope.actorId,
      clientId: envelope.clientId,
      payload: envelope.payload,
    });
    return expectedHash === envelope.entryHash
      ? null
      : 'direct-play envelope hash verification failed';
  }

  private escalate(
    reason: 'equivocation_detected' | 'tamper_detected' | 'dispute_desync',
    code: 'direct_play_equivocation' | 'direct_play_tamper',
    detail: string
  ): DirectPlayIngestResult {
    emitTamperRefusal(
      { code, layer: 'direct-play', reason: detail },
      this.onTamper
    );
    this.transitionTo('server', reason);
    return { status: 'handoff_required', reason };
  }

  snapshotForServerHandoff(): readonly DirectPlayMoveEnvelope[] {
    return [...this.acceptedBySeq.values()].sort((a, b) => a.seq - b.seq);
  }
}

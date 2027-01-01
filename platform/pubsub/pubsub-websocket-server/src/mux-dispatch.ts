import {
  MAX_MUX_REBIND_BYTES,
  MAX_MUX_SYNC_BYTES,
  MAX_MUX_TELEMETRY_BYTES,
} from '@platform/pubsub-websocket-shared/frame-limits';
import type {
  ClientFrame,
  HubFrame,
  MuxClientFrame,
} from '@platform/pubsub-websocket-shared/wire';
import type { HubMuxHandler, HubMuxIdentity } from './hub-listen-only';

export function isMuxFrame(frame: ClientFrame): frame is MuxClientFrame {
  return (
    frame.op === 'obs.beat' ||
    frame.op === 'obs.end' ||
    frame.op === 'obs.tel' ||
    frame.op === 'sync.q' ||
    frame.op === 'sync.m' ||
    frame.op === 'auth.rebind'
  );
}

export function muxByteLimitOf(frame: MuxClientFrame): number {
  if (frame.op === 'sync.q' || frame.op === 'sync.m') return MAX_MUX_SYNC_BYTES;
  return frame.op === 'auth.rebind'
    ? MAX_MUX_REBIND_BYTES
    : MAX_MUX_TELEMETRY_BYTES;
}

export type MuxDispatchResult =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'revoked';
      readonly reason: string;
      readonly epoch: number;
    }
  | { readonly kind: 'frame'; readonly frame: HubFrame };

async function runSyncMux(
  handler: HubMuxHandler,
  identity: HubMuxIdentity,
  frame: Extract<MuxClientFrame, { readonly op: 'sync.q' | 'sync.m' }>,
  connId?: string
): Promise<MuxDispatchResult> {
  const outcome =
    frame.op === 'sync.q'
      ? await handler.syncQuery(identity, frame, connId)
      : await handler.syncMutate(identity, frame, connId);
  if (outcome.kind === 'revoked') return outcome;
  if (outcome.kind === 'http') {
    return {
      kind: 'frame',
      frame: {
        op: 'sync.http',
        id: frame.id,
        reason: outcome.reason,
        ...(outcome.rebind === true ? { rebind: true } : {}),
      },
    };
  }
  return {
    kind: 'frame',
    frame: {
      op: frame.op === 'sync.q' ? 'sync.qr' : 'sync.mr',
      id: frame.id,
      status: outcome.status,
      results: outcome.results,
    },
  };
}

async function runObsMux(
  handler: HubMuxHandler,
  identity: HubMuxIdentity,
  frame: Extract<
    MuxClientFrame,
    { readonly op: 'obs.beat' | 'obs.end' | 'obs.tel' }
  >,
  connId?: string
): Promise<MuxDispatchResult> {
  const outcome =
    frame.op === 'obs.beat'
      ? await handler.obsBeat(identity, frame, connId)
      : frame.op === 'obs.end'
        ? await handler.obsEnd(identity, connId)
        : await handler.obsTelemetry(identity, frame, connId);
  if (outcome.kind === 'revoked') return outcome;
  return outcome.kind === 'full'
    ? { kind: 'frame', frame: { op: 'obs.full' } }
    : { kind: 'none' };
}

export async function runMuxHandler(
  handler: HubMuxHandler,
  identity: HubMuxIdentity,
  frame: MuxClientFrame,
  connId?: string
): Promise<MuxDispatchResult> {
  if (frame.op === 'sync.q' || frame.op === 'sync.m') {
    return runSyncMux(handler, identity, frame, connId);
  }
  if (frame.op === 'auth.rebind') {
    const outcome = await handler.authRebind(identity, frame.token, connId);
    return outcome.kind === 'revoked' ? outcome : { kind: 'none' };
  }
  return runObsMux(handler, identity, frame, connId);
}

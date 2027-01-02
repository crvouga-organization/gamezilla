import type { Logger } from '@platform/logger-shared/logger';
import type { Topic } from '@platform/pubsub-shared/topic';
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
import {
  encodeHubMuxIdentity,
  grantsThatFit,
  type HubMuxHandler,
  type HubMuxIdentity,
  type LoadedConnection,
  type RevocationNotice,
  type StoredConnection,
  USER_TOPIC_PREFIX,
} from './hub-listen-only';
import type { HubRebindBarrier, RebindWait } from './hub-rebind-barrier';
import type { MuxGate } from './mux-gate';

export function isMuxFrame(frame: ClientFrame): frame is MuxClientFrame {
  return (
    frame.op === 'obs.beat' ||
    frame.op === 'obs.end' ||
    frame.op === 'obs.tel' ||
    frame.op === 'sync.q' ||
    frame.op === 'sync.m' ||
    frame.op === 'auth.rebind' ||
    frame.op === 'grants.refresh'
  );
}

export function muxByteLimitOf(frame: MuxClientFrame): number {
  if (frame.op === 'sync.q' || frame.op === 'sync.m') return MAX_MUX_SYNC_BYTES;
  return frame.op === 'auth.rebind' || frame.op === 'grants.refresh'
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
  | { readonly kind: 'grants'; readonly topics: readonly Topic[] | null }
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
  if (frame.op === 'grants.refresh') {
    if (handler.refreshGrants === undefined) {
      return { kind: 'frame', frame: { op: 'grants.retry' } };
    }
    const outcome = await handler.refreshGrants(identity, connId);
    if (outcome.kind === 'revoked') return outcome;
    if (outcome.kind === 'retry') {
      return {
        kind: 'frame',
        frame: {
          op: 'grants.retry',
          ...(outcome.rebind === true ? { rebind: true } : {}),
        },
      };
    }
    return { kind: 'grants', topics: outcome.topics };
  }
  return runObsMux(handler, identity, frame, connId);
}

export async function applyConnectionGrantsRefresh(args: {
  readonly connection: LoadedConnection | undefined;
  readonly rawTopics: readonly Topic[] | null;
  readonly currentTopics: () => Promise<readonly Topic[]>;
  readonly saveConnection: (stored: StoredConnection) => Promise<void>;
  readonly unsubscribeTopics: (topics: readonly Topic[]) => Promise<void>;
}): Promise<{ readonly topics: readonly Topic[] | null } | null> {
  const { connection, rawTopics } = args;
  if (
    connection === undefined ||
    connection.listenOnly ||
    !connection.mux ||
    connection.identity === null
  ) {
    return null;
  }
  const reservedBytes = encodeHubMuxIdentity(connection.identity).length + 24;
  const nextGrants = grantsThatFit(rawTopics, reservedBytes);
  await args.saveConnection({
    grants: nextGrants,
    mux: true,
    identity: connection.identity,
  });
  if (nextGrants !== null) {
    const allowed = new Set(nextGrants);
    const revokedTopics = (await args.currentTopics()).filter(
      (topic) => !allowed.has(topic)
    );
    if (revokedTopics.length > 0) await args.unsubscribeTopics(revokedTopics);
  }
  return { topics: nextGrants };
}

export async function runHubMuxDispatch(args: {
  readonly connId: string;
  readonly handler: HubMuxHandler;
  readonly identity: HubMuxIdentity;
  readonly frame: MuxClientFrame;
  readonly wait: RebindWait | undefined;
  readonly rebindBarrier: HubRebindBarrier;
  readonly muxGate: MuxGate;
  readonly logger: Logger;
  readonly sendTo: (connId: string, frame: HubFrame) => void;
  readonly revokeConnection: (
    connId: string,
    reason: string,
    epoch: number
  ) => Promise<void>;
  readonly applyGrants: (
    connId: string,
    topics: readonly Topic[] | null
  ) => Promise<void>;
}): Promise<void> {
  const { connId, handler, identity, frame, wait } = args;
  let keepOpen = true;
  try {
    if (!(await args.rebindBarrier.waitForPrior(wait))) {
      keepOpen = false;
      return;
    }
    const result = await runMuxHandler(handler, identity, frame, connId);
    if (result.kind === 'revoked') {
      keepOpen = false;
      if (wait !== undefined) wait.chain.closed = true;
      await args.revokeConnection(connId, result.reason, result.epoch);
    } else if (result.kind === 'grants') {
      await args.applyGrants(connId, result.topics);
    } else if (result.kind === 'frame') {
      args.sendTo(connId, result.frame);
    }
  } catch (error) {
    args.logger.warn('hub mux handler failed', {
      op: frame.op,
      error: String(error),
    });
    if (frame.op === 'sync.q' || frame.op === 'sync.m') {
      args.sendTo(connId, { op: 'sync.http', id: frame.id, reason: 'busy' });
    } else if (frame.op === 'grants.refresh') {
      args.sendTo(connId, { op: 'grants.retry' });
    }
  } finally {
    args.rebindBarrier.finish(
      connId,
      wait,
      keepOpen && wait?.chain.closed !== true
    );
    args.muxGate.release(connId);
  }
}

export async function kickMatchingAccountSockets(args: {
  readonly topic: Topic;
  readonly revocation: RevocationNotice;
  readonly alreadyHandled: ReadonlySet<string>;
  readonly connectionPrefix: string;
  readonly listConnectionKeys: () => Promise<readonly string[]>;
  readonly loadConnection: (
    connId: string
  ) => Promise<LoadedConnection | undefined>;
  readonly hasSocket: (connId: string) => boolean;
  readonly kick: (
    connId: string,
    revocation: RevocationNotice
  ) => Promise<void>;
  readonly forget: (connId: string) => Promise<void>;
}): Promise<void> {
  const { topic, revocation, alreadyHandled, connectionPrefix } = args;
  const accountId = topic.slice(USER_TOPIC_PREFIX.length);
  const connKeys = await args.listConnectionKeys();
  for (const key of connKeys) {
    const connId = key.slice(connectionPrefix.length);
    if (alreadyHandled.has(connId)) continue;
    const connection = await args.loadConnection(connId);
    if (connection === undefined) continue;
    if (
      connection.identity?.accountId !== accountId &&
      connection.grants?.has(topic) !== true
    ) {
      continue;
    }
    if (args.hasSocket(connId)) await args.kick(connId, revocation);
    else await args.forget(connId);
  }
}

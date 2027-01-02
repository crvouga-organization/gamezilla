import type { Timers } from '@platform/clock-shared/types';
import type { Logger } from '@platform/logger-shared/logger';
import type {
  PubSubMuxAuthRevoked,
  PubSubStatus,
} from '@platform/pubsub-shared/interface';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { DecodedHubFrame } from './hub-decode.actor';
import type { MuxClientController } from './mux-client';
import {
  dispatchMuxFrame,
  endLooks,
  type Live,
  placeTopicPosition,
  type WebSocketPubSubCredentials,
} from './socket-link';
import { encodeFrame, KEEPALIVE_PING } from './wire';

export function clearRefreshState(
  live: Live,
  timers: Pick<Timers, 'clearTimeout'>
): void {
  if (live.refreshTimer !== null) {
    timers.clearTimeout(live.refreshTimer);
    live.refreshTimer = null;
  }
  live.refreshWanted = null;
  live.refreshRetriedRebind = false;
}

export function startGrantsRefresh(args: {
  readonly live: Live;
  readonly wanted: readonly Topic[];
  readonly timeoutMs: number;
  readonly timers: Pick<Timers, 'setTimeout' | 'clearTimeout'>;
  readonly onTimeout: () => void;
}): void {
  const { live, wanted, timeoutMs, timers, onTimeout } = args;
  if (live.refreshWanted !== null) return;
  live.refreshWanted = wanted;
  live.refreshRetriedRebind = false;
  live.refreshTimer = timers.setTimeout(() => {
    if (live.refreshWanted === null) return;
    clearRefreshState(live, timers);
    onTimeout();
  }, timeoutMs);
  live.socket.send(encodeFrame({ op: 'grants.refresh' }));
}

export function pruneUngrantedTopics(
  live: Live,
  isGranted: (topic: Topic) => boolean
): void {
  for (const topic of [...live.subscribed]) {
    if (!isGranted(topic)) {
      live.subscribed.delete(topic);
      live.positions.delete(topic);
    }
  }
  for (let i = live.unanswered.length - 1; i >= 0; i -= 1) {
    const topic = live.unanswered[i];
    if (topic !== undefined && !isGranted(topic)) {
      live.unanswered.splice(i, 1);
    }
  }
}

async function rebindAndRetryGrants(args: {
  readonly live: Live;
  readonly isActive: () => boolean;
  readonly wanted: () => readonly Topic[];
  readonly credentials: WebSocketPubSubCredentials;
  readonly rebindAuth: (token: string) => boolean;
  readonly logger: Logger;
  readonly timers: Pick<Timers, 'clearTimeout'>;
  readonly fallback: () => void;
}): Promise<void> {
  const { live, isActive, wanted, credentials, rebindAuth, logger } = args;
  try {
    const query = await credentials(false);
    if (!isActive() || !live.admitted || live.refreshWanted === null) return;
    const token = query['token'] ?? '';
    if (token.length > 0 && rebindAuth(token)) {
      live.refreshWanted = wanted();
      live.socket.send(encodeFrame({ op: 'grants.refresh' }));
      return;
    }
  } catch (error) {
    logger.warn('grants refresh rebind failed', { error: String(error) });
  }
  if (isActive()) {
    clearRefreshState(live, args.timers);
    args.fallback();
  }
}

export async function runLinkLook(args: {
  readonly live: Live;
  readonly how: 'now' | 'patiently';
  readonly timeoutMs: number;
  readonly timers: Timers;
  readonly onTimeout: () => void;
}): Promise<boolean> {
  const { live, how, timeoutMs, timers, onTimeout } = args;
  const { promise, resolve } = Promise.withResolvers<boolean>();
  live.looks.add(resolve);
  live.socket.send(encodeFrame({ op: 'look', patiently: how === 'patiently' }));
  const timer = timers.setTimeout(() => {
    onTimeout();
    resolve(false);
  }, timeoutMs);
  try {
    return await promise;
  } finally {
    timers.clearTimeout(timer);
  }
}

export function startLinkKeepalive(args: {
  readonly live: Live;
  readonly keepaliveMs: number;
  readonly timers: Timers;
  readonly isCurrent: () => boolean;
  readonly abandon: () => void;
}): unknown {
  const { live, keepaliveMs, timers, isCurrent, abandon } = args;
  return timers.setInterval(() => {
    if (!isCurrent()) return;
    if (live.awaitingPong) {
      abandon();
      return;
    }
    live.awaitingPong = true;
    live.socket.send(KEEPALIVE_PING);
  }, keepaliveMs);
}

export function routeDecodedHubFrame(args: {
  readonly live: Live;
  readonly frame: NonNullable<DecodedHubFrame>;
  readonly epoch: number;
  readonly muxController: MuxClientController;
  readonly hasHandler: (topic: Topic) => boolean;
  readonly onGrants: (
    topics: readonly Topic[] | undefined,
    returnWithinMs: number | undefined
  ) => void;
  readonly onGrantsUpdated: (
    topics: readonly Topic[] | undefined,
    returnWithinMs: number | undefined
  ) => void;
  readonly onGrantsRetry: (rebind: boolean) => void;
  readonly onSubackSettled: () => void;
  readonly onSeenCrowd: (returnWithinMs: number | undefined) => void;
  readonly onRefused: (topic: Topic) => void;
  readonly onRevoked: (event: PubSubMuxAuthRevoked) => void;
  readonly onMessage: (topic: Topic, data: unknown, epoch: number) => void;
}): void {
  const { live, frame, epoch } = args;
  if (frame.op === 'grants') {
    args.onGrants(frame.topics ?? undefined, frame.returnWithinMs);
    return;
  }
  if (frame.op === 'grants.updated') {
    args.onGrantsUpdated(frame.topics ?? undefined, frame.returnWithinMs);
    return;
  }
  if (frame.op === 'grants.retry') {
    args.onGrantsRetry(frame.rebind === true);
    return;
  }
  if (frame.op === 'suback') {
    const index = live.unanswered.indexOf(frame.topic);
    if (index < 0) return;
    live.unanswered.splice(index, 1);
    placeTopicPosition(
      live,
      frame.topic,
      frame.position,
      args.hasHandler(frame.topic)
    );
    args.onSubackSettled();
    return;
  }
  if (frame.op === 'seen') {
    const seen = Object.entries(frame.positions);
    args.onSeenCrowd(frame.returnWithinMs);
    for (const [topic, position] of seen) {
      placeTopicPosition(live, topic, position, args.hasHandler(topic));
    }
    endLooks(live, seen.length > 0);
    return;
  }
  if (frame.op === 'refused') {
    args.onRefused(frame.topic);
    return;
  }
  if (dispatchMuxFrame(args.muxController, frame, args.onRevoked)) return;
  if (frame.op === 'msg') args.onMessage(frame.topic, frame.data, epoch);
}

export function teardownLiveLink(
  live: Live | null,
  timers: Pick<Timers, 'clearTimeout'>
): void {
  if (live === null) return;
  clearRefreshState(live, timers);
  endLooks(live, false);
  live.decoder.stop();
  live.socket.close();
}

export function notifyStatusListeners(
  listeners: ReadonlySet<(status: PubSubStatus) => void>,
  next: PubSubStatus,
  logger: Logger
): void {
  for (const cb of [...listeners]) {
    try {
      cb(next);
    } catch (error) {
      logger.warn('onStatus error contained', { error: String(error) });
    }
  }
}

export function handleGrantsRetry(args: {
  readonly live: Live;
  readonly rebind: boolean;
  readonly isActive: () => boolean;
  readonly wanted: () => readonly Topic[];
  readonly credentials: WebSocketPubSubCredentials;
  readonly rebindAuth: (token: string) => boolean;
  readonly logger: Logger;
  readonly timers: Pick<Timers, 'clearTimeout'>;
  readonly fallback: () => void;
}): void {
  const { live, rebind } = args;
  if (!live.admitted || live.refreshWanted === null) return;
  if (rebind && !live.refreshRetriedRebind) {
    live.refreshRetriedRebind = true;
    void rebindAndRetryGrants(args);
    return;
  }
  clearRefreshState(live, args.timers);
  args.fallback();
}

import { installActorHost } from '@platform/actor-shared/actor';
import { inspectableHost } from '@platform/actor-shared/actor-inspection';
import {
  actorName,
  browserActorHost,
} from '@platform/browser-client/actor-transport';
import { webPageLifecycle } from '@platform/browser-client/web-page-lifecycle';
import { installForegroundWork } from '@platform/clock-shared/foreground-work';
import type { Clock, Timers } from '@platform/clock-shared/types';
import { actorDelivery, type Paint } from './actor-delivery';
import workerUrl from './actor-worker-boot?worker&url';
import { prioritizeSimulation } from './simulation-priority';

const names = new Set(
  Object.keys(
    import.meta.glob('../../../../{platform,product}/**/src/*.actor.ts')
  ).map(actorName)
);
const POOLED_ACTORS = new Set([
  'chess-computation',
  'study-pgn',
  'game-replay',
  'history-index',
  'attempt-summary',
  'profile-ranking',
  'avatar-svg',
  'feedback-media',
  'personal-data-export',
  'sokoban-relay',
  'sokoban-solver',
  'numberlink-path-check',
  'battleship-analysis',
  'connect-four-analysis',
  'quoridor-analysis',
]);

const SHARED_ACTORS = new Set([
  'sync-decode',
  'sync-merge-plan',
  'sync-wire',
  'sync-post',
  'hub-decode',
  'room-decode',
  'room-replay',
  'space-room',
  'match-room',
  'telemetry-batch',
  'catalogue-decode',
  'archive-search',
]);

export function installBrowserActors(
  timers: Timers,
  clock: Clock,
  frame: Paint
) {
  const host = browserActorHost(workerUrl, names, timers, {
    pooled: POOLED_ACTORS,
    shared: SHARED_ACTORS,
  });
  const work = installForegroundWork(clock, timers, host.setPressure);
  const page = webPageLifecycle();
  work.hidden(page.isHidden());
  const stopVisibility = page.onVisibility(work.hidden);
  const delivery = actorDelivery({
    frame,
    timers,
    clock,
    setPressure: work.slow,
    background: POOLED_ACTORS,
  });
  const { open, inspect } = inspectableHost(
    prioritizeSimulation(delivery.pace(host), work.hold),
    clock
  );
  const remove = installActorHost(open, host.warm);
  function dispose() {
    remove();
    stopVisibility();
    host.dispose();
    work.dispose();
    delivery.dispose();
  }
  return {
    dispose,
    inspect,
    inspectDelivery: () => ({
      ...delivery.inspect(),
      constrained: work.limited(),
    }),
  };
}

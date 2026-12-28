import { installActorHost } from '@platform/actor-shared/actor';
import { inspectableHost } from '@platform/actor-shared/actor-inspection';
import { browserActorHost } from '@platform/browser-client/actor-transport';
import { webPageLifecycle } from '@platform/browser-client/web-page-lifecycle';
import { installForegroundWork } from '@platform/clock-shared/foreground-work';
import type { Clock, Timers } from '@platform/clock-shared/types';
import { actorDelivery, type Paint } from './actor-delivery';
import workerUrl from './actor-worker-boot?worker&url';
import { prioritizeSimulation } from './simulation-priority';

const POOLED_ACTORS = new Set(
  'attempt-summary avatar-svg battleship-analysis chess-computation connect-four-analysis feedback-media game-replay history-index numberlink-path-check personal-data-export profile-ranking quoridor-analysis sokoban-relay sokoban-solver study-pgn'.split(
    ' '
  )
);

const SHARED_ACTORS = new Set(
  'archive-search catalogue-decode hub-decode match-room room-decode room-replay space-room sync-decode sync-merge-plan sync-post sync-wire telemetry-batch'.split(
    ' '
  )
);

const DEDICATED_ACTORS = new Set(
  'light-cycles-3-simulation light-cycles-4-simulation light-cycles-simulation path-background pong-simulation word-tiles'.split(
    ' '
  )
);

export const ACTOR_NAMES = new Set([
  ...POOLED_ACTORS,
  ...SHARED_ACTORS,
  ...DEDICATED_ACTORS,
]);

export function installBrowserActors(
  timers: Timers,
  clock: Clock,
  frame: Paint
) {
  const host = browserActorHost(workerUrl, ACTOR_NAMES, timers, {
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

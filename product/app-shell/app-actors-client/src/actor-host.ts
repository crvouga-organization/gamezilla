import { installActorHost } from '@platform/actor-shared/actor';
import { inspectableHost } from '@platform/actor-shared/actor-inspection';
import {
  actorName,
  browserActorHost,
} from '@platform/browser-client/actor-transport';
import type { Clock, Timers } from '@platform/clock-shared/types';
import { actorDelivery, type Paint } from './actor-delivery';
import workerUrl from './actor-worker-boot?worker&url';

const names = new Set(
  Object.keys(
    import.meta.glob('../../../../{platform,product}/**/src/*.actor.ts')
  ).map(actorName)
);
export function installBrowserActors(
  timers: Timers,
  clock: Clock,
  frame: Paint
) {
  const pooled = new Set([
    'chess-computation',
    'study-pgn',
    'game-replay',
    'profile-ranking',
    'feedback-media',
    'personal-data-export',
    'sokoban-relay',
    'battleship-analysis',
    'connect-four-analysis',
    'quoridor-analysis',
  ]);
  const host = browserActorHost(workerUrl, names, timers, { pooled });
  const delivery = actorDelivery({
    frame,
    timers,
    clock,
    setPressure: host.setPressure,
    background: pooled,
  });
  const { open, inspect } = inspectableHost(delivery.pace(host), clock);
  const remove = installActorHost(open, host.warm);
  function dispose() {
    remove();
    host.dispose();
    delivery.dispose();
  }
  return { dispose, inspect, inspectDelivery: delivery.inspect };
}

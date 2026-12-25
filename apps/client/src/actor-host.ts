import { installActorHost } from '@platform/actor-shared/actor';
import { inspectableHost } from '@platform/actor-shared/actor-inspection';
import {
  actorName,
  browserActorHost,
} from '@platform/browser-client/actor-transport';
import type { Clock, Timers } from '@platform/clock-shared/types';
import workerUrl from './actor-worker-boot?worker&url';

const names = new Set(
  Object.keys(
    import.meta.glob('../../../{platform,product}/**/src/*.actor.ts')
  ).map(actorName)
);
export function installBrowserActors(timers: Timers, clock: Clock) {
  const pooled = new Set([
    'chess-computation',
    'study-pgn',
    'sokoban-relay',
    'battleship-analysis',
    'connect-four-analysis',
    'quoridor-analysis',
  ]);
  const host = browserActorHost(workerUrl, names, timers, { pooled });
  const { open, inspect } = inspectableHost(host, clock);
  const remove = installActorHost(open);
  function dispose() {
    remove();
    host.dispose();
  }
  return { dispose, inspect };
}

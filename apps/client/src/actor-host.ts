import { installActorHost } from '@platform/async-shared/actor';
import {
  actorName,
  browserActorHost,
} from '@platform/browser-client/actor-transport';
import type { Timers } from '@platform/clock-shared/types';
import workerUrl from './actor-worker?worker&url';

const names = new Set(
  Object.keys(
    import.meta.glob('../../../{platform,product}/**/src/*.actor.ts')
  ).map(actorName)
);
export function installBrowserActors(timers: Timers): () => void {
  const pooled = new Set(['chess-computation', 'study-pgn', 'sokoban-relay']);
  const host = browserActorHost(workerUrl, names, timers, { pooled });
  const remove = installActorHost(host);
  return () => {
    remove();
    host.dispose();
  };
}

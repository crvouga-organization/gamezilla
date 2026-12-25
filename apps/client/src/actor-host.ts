// @io-wall-ok build
import { installActorHost } from '@platform/async-shared/actor';
import { browserActorHost } from '@platform/browser-client/actor-transport';
import type { Timers } from '@platform/clock-shared/types';
import { actorName } from './actor-names';
import workerUrl from './actor-worker?worker&url';

// Vite emits only keys here. Only the worker has imports for the entries.
const names = new Set(
  Object.keys(
    import.meta.glob('../../../{platform,product}/**/src/*.actor.ts')
  ).map(actorName)
);
export function installBrowserActors(timers: Timers): () => void {
  return installActorHost(browserActorHost(workerUrl, names, timers));
}

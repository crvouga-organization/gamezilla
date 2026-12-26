import type { Timers } from '@platform/clock-shared/types';
import { type ActorEntry, type ActorHost, localPorts } from './actor-protocol';

export function controlledActorHost(
  entries: ReadonlyMap<string, ActorEntry>,
  timers: Timers,
  delayMs: number
): ActorHost {
  return (name) => {
    const entry = entries.get(name);
    if (!entry) return null;
    const [client, worker] = localPorts((deliver) => {
      timers.setTimeout(deliver, delayMs);
    });
    entry(worker);
    return client;
  };
}

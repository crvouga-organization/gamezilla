import type { ActorEntry } from '@platform/actor-shared/actor';
import {
  actorName,
  serveActorWorker,
} from '@platform/browser-client/actor-transport';

import { monotonicClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';

const entries = import.meta.glob<ActorEntry>(
  '../../../../{platform,product}/**/src/*.actor.ts',
  { import: 'default' }
);
serveActorWorker(async (name) => {
  const matches = Object.entries(entries).filter(
    ([path]) => actorName(path) === name
  );
  const load = matches[0]?.[1];
  if (matches.length !== 1 || !load)
    throw new Error('Missing or ambiguous actor entry');
  const entry = await load();
  return (port) => entry(port, monotonicClock, wallTimers);
});

// @io-wall-ok build
import type { ActorEntry } from '@platform/async-shared/actor';
import { serveActorWorker } from '@platform/browser-client/actor-transport';
import { actorName } from './actor-names';

const entries = import.meta.glob<ActorEntry>(
  '../../../{platform,product}/**/src/*.actor.ts',
  { import: 'default' }
);
serveActorWorker(async (name) => {
  const matches = Object.entries(entries).filter(
    ([path]) => actorName(path) === name
  );
  const load = matches[0]?.[1];
  if (matches.length !== 1 || !load)
    throw new Error('Missing or ambiguous actor entry');
  return load();
});

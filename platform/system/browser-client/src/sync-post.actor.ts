// @io-wall-ok network
import { actorEntry } from '@platform/actor-shared/actor';
import { syncPost } from './sync-post';

export default actorEntry(syncPost((url, init) => globalThis.fetch(url, init)));

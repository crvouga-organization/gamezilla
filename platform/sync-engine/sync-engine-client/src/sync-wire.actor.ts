import { actorEntry } from '@platform/async-shared/actor';
import { syncWire } from './sync-wire';

export default actorEntry(syncWire);

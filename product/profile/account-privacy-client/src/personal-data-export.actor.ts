import { actorEntry } from '@platform/actor-shared/actor';
import { exportPart } from './prepare-downloads';

export default actorEntry({
  ...exportPart,
  create: () => (text) => new Blob([text]),
});

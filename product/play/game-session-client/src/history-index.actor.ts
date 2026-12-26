import { actorEntry } from '@platform/actor-shared/actor';
import { indexContract, indexLine } from './history-index';

export default actorEntry({
  ...indexContract,
  create: () => (page) => page.map(indexLine),
  transferOutput: (page) =>
    page.flatMap(({ starts }) =>
      starts?.buffer instanceof ArrayBuffer ? [starts.buffer] : []
    ),
});

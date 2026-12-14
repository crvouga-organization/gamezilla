import { artifact } from '../tool-reports';
export default artifact(
  'Unused dependencies',
  '.cache/architecture/unused.json',
  'bun run deps:unused'
);

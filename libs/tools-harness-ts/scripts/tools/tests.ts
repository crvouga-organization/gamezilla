import { artifact } from '../tool-reports';
export default artifact(
  'Test coverage',
  '.cache/coverage/summary.json',
  'bun run verify:coverage'
);

import { report } from '../tool-reports';
export default report('Engineering rules', () => [
  'bun',
  'libs/tools-harness-ts/scripts/p10-coverage.ts',
  '--measure',
]);

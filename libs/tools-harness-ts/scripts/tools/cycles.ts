import { report } from '../tool-reports';
export default report('Runtime cycles', () => [
  'bun',
  'libs/tools-harness-ts/scripts/verify-runtime-cycles.ts',
]);

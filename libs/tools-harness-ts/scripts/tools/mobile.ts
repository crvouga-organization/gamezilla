import { report } from '../tool-reports';
export default report('Mobile readiness', () => [
  'bun',
  'libs/tools-harness-ts/scripts/mobile-release-status.ts',
  '--json',
  '--no-fail',
]);

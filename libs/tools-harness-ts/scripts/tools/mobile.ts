import { report } from '../tool-reports';
export default report(
  'Mobile readiness',
  '<p>Check signing configuration and protected environments with the host GitHub account.</p>',
  () => [
    'bun',
    'libs/tools-harness-ts/scripts/mobile-release-status.ts',
    '--json',
    '--no-fail',
  ]
);

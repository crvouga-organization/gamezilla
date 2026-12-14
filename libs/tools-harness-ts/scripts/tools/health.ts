import { report } from '../tool-reports';
export default report(
  'Production diagnostics',
  '<p>Read production observability data using the configured host credentials.</p>',
  () => [
    'bun',
    'libs/secrets-server-ts/scripts/obs.ts',
    'production-diagnostics',
  ],
  { reportExit: true }
);

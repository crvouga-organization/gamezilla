import { report } from '../tool-reports';
export default report(
  'Production diagnostics',
  () => [
    'bun',
    'libs/secrets-server-ts/scripts/obs.ts',
    'production-diagnostics',
  ],
  { reportExit: true }
);

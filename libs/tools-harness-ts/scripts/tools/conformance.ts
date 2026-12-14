import { report } from '../tool-reports';
export default report(
  'Conformance',
  () => ['bun', 'libs/tools-harness-ts/scripts/conformance-report.ts'],
  { reportExit: true }
);

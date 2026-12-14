import { report } from '../tool-reports';
export default report(
  'Conformance',
  '<p>Compare existing evidence with current specifications.</p>',
  () => ['bun', 'libs/tools-harness-ts/scripts/conformance-report.ts'],
  { reportExit: true }
);

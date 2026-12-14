import { report } from '../tool-reports';
export default report(
  'Runtime cycles',
  '<p>Check the runtime import graph for cycles.</p>',
  () => ['bun', 'libs/tools-harness-ts/scripts/verify-runtime-cycles.ts']
);

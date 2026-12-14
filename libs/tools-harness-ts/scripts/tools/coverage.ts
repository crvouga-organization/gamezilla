import { report } from '../tool-reports';
export default report(
  'Engineering rules',
  '<p>Measure repository rule coverage.</p>',
  () => ['bun', 'libs/tools-harness-ts/scripts/p10-coverage.ts', '--measure']
);

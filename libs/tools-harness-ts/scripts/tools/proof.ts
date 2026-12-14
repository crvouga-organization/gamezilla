import { report } from '../tool-reports';
export default report(
  'Verification evidence',
  () => ['bun', 'libs/tools-harness-ts/scripts/proof-bundle.ts'],
  { file: '.cache/proof/manifest.json' }
);

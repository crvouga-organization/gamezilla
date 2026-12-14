import { report } from '../tool-reports';
export default report(
  'Verification evidence',
  '<p>Collect current evidence against origin/main.</p>',
  () => ['bun', 'libs/tools-harness-ts/scripts/proof-bundle.ts'],
  { file: '.cache/proof/manifest.json' }
);

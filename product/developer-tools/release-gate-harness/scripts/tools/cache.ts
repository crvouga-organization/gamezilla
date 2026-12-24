import {
  packageField,
  packageName,
} from '@platform/workspace-cli-harness/package-field';
import { SetupError } from '@platform/os-server/tool-form';
import { report } from '../tool-reports';

function cache(form: FormData) {
  const pkg = packageName(form);
  if (!pkg) throw new SetupError('Choose a workspace package.');
  return [
    'bun',
    'platform/build/workspace-cli-harness/scripts/verify-cache-hygiene.ts',
    '--explain',
    pkg,
  ];
}
export default report('Cache impact', packageField(true), cache, {
  agent: { inputs: { pkg: 'string' }, required: ['pkg'] },
});

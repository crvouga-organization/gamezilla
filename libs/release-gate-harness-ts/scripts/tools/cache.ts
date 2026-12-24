import {
  packageField,
  packageName,
} from '@libs/tools-harness-ts/package-field';
import { SetupError } from '@pkgs/os-server-ts/tool-form';
import { report } from '../tool-reports';

function cache(form: FormData) {
  const pkg = packageName(form);
  if (!pkg) throw new SetupError('Choose a workspace package.');
  return [
    'bun',
    'libs/tools-harness-ts/scripts/verify-cache-hygiene.ts',
    '--explain',
    pkg,
  ];
}
export default report('Cache impact', packageField(true), cache, {
  agent: { inputs: { pkg: 'string' }, required: ['pkg'] },
});

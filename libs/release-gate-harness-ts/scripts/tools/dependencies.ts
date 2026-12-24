import {
  packageField,
  packageName,
} from '@libs/tools-harness-ts/package-field';
import { field, SetupError } from '@pkgs/os-server-ts/tool-form';
import { report } from '../tool-reports';

function dependencies(form: FormData) {
  const pkg = packageName(form);
  const scope = field(form, 'scope') || 'src';
  if (!['src', 'declared', 'all'].includes(scope))
    throw new SetupError('Choose an import scope.');
  return [
    'bun',
    'libs/tools-harness-ts/scripts/render-package-deps-graph.ts',
    ...(pkg ? ['--package', pkg] : ['--summary']),
    ...(scope === 'src' ? [] : ['--' + scope]),
  ];
}
export default report('Package dependencies', packageField(), dependencies, {
  agent: {
    inputs: { pkg: 'string', scope: ['src', 'declared', 'all'] },
    notes: 'Default src. Omit pkg for a summary.',
  },
});

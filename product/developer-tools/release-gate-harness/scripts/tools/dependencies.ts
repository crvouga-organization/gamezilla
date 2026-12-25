import { field, SetupError } from '@platform/os-server/tool-form';
import {
  packageField,
  packageName,
} from '@platform/workspace-cli-harness/package-field';
import { report } from '../tool-reports';

function dependencies(form: FormData) {
  const pkg = packageName(form);
  const scope = field(form, 'scope') || 'src';
  if (!['src', 'declared', 'all'].includes(scope))
    throw new SetupError('Choose an import scope.');
  return [
    'bun',
    'platform/build/workspace-cli-harness/scripts/render-package-deps-graph.ts',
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

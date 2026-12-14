import { field, SetupError } from '@pkgs/os-server-ts/tool-form';
import { packageField, packageName } from '../package-field';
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
export default report(
  'Package dependencies',
  packageField() +
    '<label>Scope<select name="scope"><option value="src">Source imports</option><option value="declared">Declared dependencies</option><option value="all">All imports</option></select></label><p>Leave the package blank for a workspace summary.</p>',
  dependencies,
  {
    agent: {
      inputs: { pkg: 'string', scope: ['src', 'declared', 'all'] },
      notes: 'Default src. Omit pkg for a summary.',
    },
  }
);

import workspace from '../../../oxlint.config.mts';

const solid = workspace.overrides.find(
  (scope) => 'plugins' in scope && 'solid/reactivity' in scope.rules
);
if (!solid) throw new Error('Missing workspace Solid lint rules');

export default {
  ...workspace,
  overrides: [{ ...solid, files: ['**/*.ts', '**/*.tsx'] }],
};

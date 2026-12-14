import { field } from '@pkgs/os-server-ts/tool-form';
import { report } from '../tool-reports';
export default report(
  'Open alerts',
  { task: 'report', subject: 'alerts' },
  (form) => [
    'bun',
    'libs/observability-server-ts/scripts/alerts.ts',
    '--json',
    ...(['prd', 'dev'].includes(field(form, 'env'))
      ? ['--env', field(form, 'env')]
      : []),
  ],
  { agent: { inputs: { env: ['prd', 'dev'] } } }
);

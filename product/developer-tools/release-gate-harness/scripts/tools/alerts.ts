import { field } from '@platform/os-server/tool-form';
import { report } from '../tool-reports';
export default report(
  'Open alerts',
  { task: 'report', subject: 'alerts' },
  (form) => [
    'bun',
    'product/infrastructure/infra-observability-server/scripts/alerts.ts',
    '--json',
    ...(['prd', 'dev'].includes(field(form, 'env'))
      ? ['--env', field(form, 'env')]
      : []),
  ],
  { agent: { inputs: { env: ['prd', 'dev'] } } }
);

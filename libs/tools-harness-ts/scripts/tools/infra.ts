import { report } from '../tool-reports';
export default report(
  'Infrastructure map',
  '<p>Review delivery workflows, services and infrastructure connections.</p>',
  () => [
    'bun',
    'libs/infra-shared-ts/scripts/render-infra-map.ts',
    '--overview',
  ]
);

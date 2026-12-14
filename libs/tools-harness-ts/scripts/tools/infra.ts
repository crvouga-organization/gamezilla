import { report } from '../tool-reports';
export default report('Infrastructure map', () => [
  'bun',
  'libs/infra-shared-ts/scripts/render-infra-map.ts',
  '--overview',
]);

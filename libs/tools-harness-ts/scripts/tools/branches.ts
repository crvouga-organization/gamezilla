import { report } from '../tool-reports';
export default report(
  'Branch review',
  () => ['bun', 'libs/tools-harness-ts/scripts/git-hygiene.ts'],
  {
    agent: {
      inputs: {},
      writes:
        'Fetch and prune remote tracking references. Preview branch cleanup.',
    },
  }
);

import { report } from '../tool-reports';
export default report(
  'Branch review',
  '<p>Fetch and prune remote tracking references, then preview local cleanup. No local branches are deleted.</p>',
  () => ['bun', 'libs/tools-harness-ts/scripts/git-hygiene.ts'],
  {
    agent: {
      inputs: {},
      writes:
        'Fetch and prune remote tracking references. Preview branch cleanup.',
    },
  }
);

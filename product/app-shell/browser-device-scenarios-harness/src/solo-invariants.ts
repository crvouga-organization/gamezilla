import { keptContracts } from '@platform/storage-scenarios-harness/kept-contracts';
import type { SoloWorld } from './solo-world';
import { judgeSolo } from './solo-world';

const TWO_TABS =
  'product/spaces/spaces-client/tests/solo-spaces-in-two-tabs.test.ts';
const DEVICE_CONTRACTS =
  'product/app-shell/browser-device-scenarios-harness/tests/device-contracts.test.ts';
const PROVEN = { trust: 'proven', basis: TWO_TABS } as const;

export const SOLO_INVARIANTS = keptContracts(
  {
    domain: 'persistence',
    findingsOf: ({ findings }: SoloWorld) => findings,
    judge: judgeSolo,
  },
  [
    {
      ...PROVEN,
      rule: 'stays',
      timing: 'step',
      guarantee: 'safety',
      id: 'solo-spaces.a-started-space-stays',
      contract:
        'A space that was started is kept on the device until the server has it, whatever other tabs do, unless the browser itself loses its storage.',
      scope: 'every space',
      severity: 'critical',
      evidence: 'the space that is gone',
    },
    {
      ...PROVEN,
      rule: 'stopped',
      timing: 'step',
      guarantee: 'safety',
      id: 'solo-spaces.a-stopped-space-does-not-run',
      contract:
        'A space that was stopped runs neither on the device nor on the server, also when it was shared at that moment.',
      scope: 'every space',
      severity: 'critical',
      evidence: 'the space and where it runs',
    },
    {
      ...PROVEN,
      rule: 'name',
      timing: 'step',
      guarantee: 'safety',
      id: 'solo-spaces.the-last-name-counts',
      contract:
        'A space has the last name it was given, before, during and after it is shared.',
      scope: 'every space',
      severity: 'high',
      evidence: 'the name it has and the names it may have',
    },
    {
      ...PROVEN,
      rule: 'one place',
      timing: 'step',
      guarantee: 'transaction',
      id: 'solo-spaces.a-space-lives-in-one-place',
      contract:
        'Once the server has a space, the device no longer treats it as its own.',
      scope: 'every space',
      severity: 'critical',
      evidence: 'the space that is in both places',
    },
    {
      rule: 'code',
      timing: 'step',
      guarantee: 'safety',
      id: 'solo-spaces.no-failure-is-left-alone',
      contract:
        'No error of the browser escapes: every refused read, write or lock is answered to whoever asked.',
      scope: 'every page',
      severity: 'high',
      evidence: 'the error',
      basis: DEVICE_CONTRACTS,
      trust: 'proven',
    },
    {
      rule: 'answered',
      timing: 'settled',
      guarantee: 'liveness',
      id: 'solo-spaces.every-wish-is-answered',
      contract:
        'Once every tab is shown again, every start, stop, new name and share succeeds or fails.',
      scope: 'every open page',
      severity: 'high',
      evidence: 'what still waits',
      basis: DEVICE_CONTRACTS,
      trust: 'proven',
    },
    {
      ...PROVEN,
      rule: 'views',
      timing: 'settled',
      guarantee: 'eventual',
      id: 'solo-spaces.every-tab-shows-the-same-spaces',
      contract:
        'Every shown page knows the spaces the device keeps, also when another tab changed them while the page was away.',
      scope: 'every open page',
      severity: 'high',
      evidence: 'what the page shows and what is kept',
    },
    {
      ...PROVEN,
      rule: 'finishes',
      timing: 'settled',
      guarantee: 'recovery',
      id: 'solo-spaces.an-interrupted-share-is-finished',
      contract:
        'A share that ended with its tab is finished by the next tab that opens the space.',
      scope: 'every space that was being shared',
      severity: 'critical',
      evidence: 'the space that is still on its way',
    },
    {
      ...PROVEN,
      rule: 'works',
      timing: 'settled',
      guarantee: 'recovery',
      id: 'solo-spaces.every-tab-works-again',
      contract:
        'Once the troubles are over, every tab can start a space, and another tab can name, share and stop it.',
      scope: 'every open tab and a new one',
      severity: 'critical',
      evidence: 'the spaces that could not be used',
    },
  ]
);

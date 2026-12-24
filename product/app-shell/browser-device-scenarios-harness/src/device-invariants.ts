import { keptContracts } from '@platform/storage-scenarios-harness/kept-contracts';
import type { DeviceWorld } from './device-world';
import { judgeDevice } from './device-world';

const LEASE_TESTS =
  'product/app-shell/app-root-shared/tests/sync-owner-lock.test.ts';
const SECURE_TESTS = 'platform/secrets/secure-storage-web-client/tests';

export const DEVICE_INVARIANTS = keptContracts(
  {
    domain: 'persistence',
    findingsOf: ({ findings }: DeviceWorld) => findings,
    judge: judgeDevice,
  },
  [
    {
      rule: 'notes stay',
      timing: 'step',
      guarantee: 'safety',
      id: 'browser-device.a-saved-choice-stays',
      contract:
        'A choice that was reported as saved is kept, whatever other tabs save at the same time, until the browser itself loses its storage.',
      scope: 'every choice in the device area',
      severity: 'critical',
      evidence: 'the choices that are gone',
      basis: 'platform/kv/kv-client/tests/device-transaction.test.ts',
      trust: 'proven',
    },
    {
      rule: 'once',
      timing: 'step',
      guarantee: 'transaction',
      id: 'browser-device.an-edit-happens-once',
      contract: 'An edit of a kept value takes effect at most once.',
      scope: 'every choice in the device area',
      severity: 'high',
      evidence: 'the list with the repeated choice',
      basis: 'platform/kv/kv-client/tests/device-transaction.test.ts',
      trust: 'proven',
    },
    {
      rule: 'person stays',
      timing: 'step',
      guarantee: 'safety',
      id: 'browser-device.the-last-sign-in-counts',
      contract:
        'Whoever signed in last stays signed in, and after a sign-out nobody is, whichever tab it happened in.',
      scope: 'the kept sign-in',
      severity: 'critical',
      evidence: 'who should be signed in and who is kept',
      basis: `${SECURE_TESTS}/impl-web.test.ts`,
      trust: 'proven',
    },
    {
      rule: 'code',
      timing: 'step',
      guarantee: 'safety',
      id: 'browser-device.no-failure-is-left-alone',
      contract:
        'No error of the browser escapes: every refused read, write or lock is answered to whoever asked.',
      scope: 'every page',
      severity: 'high',
      evidence: 'the error',
      basis: `${SECURE_TESTS}/return-to-a-page.test.ts`,
      trust: 'provisional',
    },
    {
      rule: 'answered',
      timing: 'settled',
      guarantee: 'liveness',
      id: 'browser-device.every-edit-is-answered',
      contract:
        'Once every tab is shown again, every edit and every sign-in succeeds or fails.',
      scope: 'every open page',
      severity: 'high',
      evidence: 'what still waits',
      basis: 'platform/kv/kv-client/tests/device-transaction.test.ts',
      trust: 'provisional',
    },
    {
      rule: 'views',
      timing: 'settled',
      guarantee: 'eventual',
      id: 'browser-device.every-tab-knows-who-is-signed-in',
      contract:
        'Every shown page knows who is signed in, also when that changed in another tab while the page was away.',
      scope: 'every open page',
      severity: 'critical',
      evidence: 'the page, whom it shows and who is signed in',
      basis: `${SECURE_TESTS}/return-to-a-page.test.ts`,
      trust: 'proven',
    },
    {
      rule: 'hands over',
      timing: 'settled',
      guarantee: 'liveness',
      id: 'browser-device.a-left-page-hands-over-uploads',
      contract:
        'A page that was left does not keep the duty to upload while another tab runs and nobody uploads.',
      scope: 'every page the browser keeps for a return',
      severity: 'critical',
      evidence: 'the left page that keeps the duty',
      basis: LEASE_TESTS,
      trust: 'proven',
    },
    {
      rule: 'uploads',
      timing: 'settled',
      guarantee: 'liveness',
      id: 'browser-device.a-running-tab-uploads',
      contract:
        'As long as any tab runs, one of them uploads saved work. A tab that was left, frozen or ended hands this over.',
      scope: 'every tab that runs',
      severity: 'critical',
      evidence: 'the running pages of which none uploads',
      basis: LEASE_TESTS,
      trust: 'proven',
    },
    {
      rule: 'works',
      timing: 'settled',
      guarantee: 'recovery',
      id: 'browser-device.every-tab-saves-again',
      contract:
        'Once the troubles are over every open tab, and a new one, can save.',
      scope: 'every open tab and a new one',
      severity: 'critical',
      evidence: 'how much is unsaved',
      basis: 'platform/kv/kv-client/tests/device-transaction.test.ts',
      trust: 'provisional',
    },
  ]
);

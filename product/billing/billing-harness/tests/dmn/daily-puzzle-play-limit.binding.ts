import { bindDecisions } from '@platform/dmn-shared/registry';
import { dailyIdentityQuotaApplicationLayer } from '@product/permissions-harness/application';
import { ACTION } from '@product/permissions-shared/permission-catalog';

bindDecisions({
  spec: 'daily-puzzle-play-limit',
  layers: {
    'application decision': dailyIdentityQuotaApplicationLayer({
      quota: ACTION.puzzlePlayStart,
      countInput: 'puzzles started today',
      deniedReason: 'daily puzzle play limit reached',
    }),
  },
});

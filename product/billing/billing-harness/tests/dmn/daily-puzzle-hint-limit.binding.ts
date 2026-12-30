import { bindDecisions } from '@platform/dmn-shared/registry';
import { dailyIdentityQuotaApplicationLayer } from '@product/permissions-harness/application';
import { ACTION } from '@product/permissions-shared/permission-catalog';

bindDecisions({
  spec: 'daily-puzzle-hint-limit',
  layers: {
    'application decision': dailyIdentityQuotaApplicationLayer({
      quota: ACTION.puzzleHintUse,
      countInput: 'puzzle hints used today',
      deniedReason: 'daily puzzle hint limit reached',
    }),
  },
});

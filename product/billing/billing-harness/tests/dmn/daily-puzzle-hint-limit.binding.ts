import { dailyPlanQuotaApplicationLayer } from '@libs/permissions-harness-ts/application';
import { ACTION } from '@libs/permissions-shared-ts/permission-catalog';
import { bindDecisions } from '@pkgs/dmn-shared-ts/registry';

bindDecisions({
  spec: 'daily-puzzle-hint-limit',
  layers: {
    'application decision': dailyPlanQuotaApplicationLayer({
      quota: ACTION.puzzleHintUse,
      countInput: 'puzzle hints used today',
      deniedReason: 'daily puzzle hint limit reached',
    }),
  },
});

import { dailyPlanQuotaApplicationLayer } from '@product/permissions-harness/application';
import { ACTION } from '@product/permissions-shared/permission-catalog';
import { bindDecisions } from '@platform/dmn-shared/registry';

bindDecisions({
  spec: 'daily-puzzle-play-limit',
  layers: {
    'application decision': dailyPlanQuotaApplicationLayer({
      quota: ACTION.puzzlePlayStart,
      countInput: 'puzzles started today',
      deniedReason: 'daily puzzle play limit reached',
    }),
  },
});

import { dailyPlanQuotaApplicationLayer } from '@libs/permissions-harness-ts/application';
import { ACTION } from '@libs/permissions-shared-ts/permission-catalog';
import { bindDecisions } from '@pkgs/dmn-shared-ts/registry';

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

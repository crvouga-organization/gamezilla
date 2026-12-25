import { dailyPlanQuotaApplicationLayer } from '@libs/permissions-harness-ts/application';
import { ACTION } from '@libs/permissions-shared-ts/permission-catalog';
import { bindDecisions } from '@pkgs/dmn-shared-ts/registry';

bindDecisions({
  spec: 'daily-online-game-limit',
  layers: {
    'application decision': dailyPlanQuotaApplicationLayer({
      quota: ACTION.onlineGameStart,
      countInput: 'online games started today',
      deniedReason: 'daily online game limit reached',
    }),
  },
});

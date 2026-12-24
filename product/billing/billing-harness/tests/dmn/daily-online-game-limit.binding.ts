import { dailyPlanQuotaApplicationLayer } from '@product/permissions-harness/application';
import { ACTION } from '@product/permissions-shared/permission-catalog';
import { bindDecisions } from '@platform/dmn-shared/registry';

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

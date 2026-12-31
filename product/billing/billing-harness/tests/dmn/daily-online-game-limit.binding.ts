import { bindDecisions } from '@platform/dmn-shared/registry';
import { dailyIdentityQuotaApplicationLayer } from '@product/permissions-harness/application';
import { ACTION } from '@product/permissions-shared/permission-catalog';

bindDecisions({
  spec: 'daily-online-game-limit',
  layers: {
    'application decision': dailyIdentityQuotaApplicationLayer({
      quota: ACTION.onlineGameStart,
      countInput: 'online games started today',
      deniedReason: 'daily online game limit reached',
    }),
  },
});

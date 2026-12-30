import { bindDecisions } from '@platform/dmn-shared/registry';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { dailyQuotaLayers } from '@product/permissions-harness/quota-layers';
import { ACTION } from '@product/permissions-shared/permission-catalog';

bindDecisions({
  spec: 'daily-online-game-limit',
  layers: dailyQuotaLayers(BILLING_TABLES, {
    quota: ACTION.onlineGameStart,
    countInput: 'online games started today',
    deniedReason: 'daily online game limit reached',
  }),
});

import { bindDecisions } from '@platform/dmn-shared/registry';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { dailyQuotaLayers } from '@product/permissions-harness/quota-layers';
import { ACTION } from '@product/permissions-shared/permission-catalog';

bindDecisions({
  spec: 'daily-puzzle-hint-limit',
  layers: dailyQuotaLayers(BILLING_TABLES, {
    quota: ACTION.puzzleHintUse,
    countInput: 'puzzle hints used today',
    deniedReason: 'daily puzzle hint limit reached',
  }),
});

import { bindDecisions } from '@platform/dmn-shared/registry';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { accessApplicationLayer } from '@product/permissions-harness/application';
import { accessClientLayer } from '@product/permissions-harness/client-layers';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  queryGuardOperation,
  routeGuardOperation,
} from '@product/permissions-shared/server';
import { accessServerLayer } from '@product/permissions-shared/server-layers';
import {
  BILLING_ROUTE_TABLES,
  openBillingPortal,
  seedBillingCustomer,
  subscribe,
} from './billing-routes';

bindDecisions({
  spec: 'access',
  layers: {
    'application decision': accessApplicationLayer(),
    'server enforcement': accessServerLayer({
      tables: BILLING_ROUTE_TABLES,
      seed: seedBillingCustomer,
      routes: {
        subscribe,
        'use the billing portal': openBillingPortal,
        'earn a matched game reward': routeGuardOperation(
          PERMISSION.matchedGameReward
        ),
        'get notifications': routeGuardOperation(
          PERMISSION.notificationsReceive
        ),
        'wait for a match': routeGuardOperation(PERMISSION.matchmakingUse),
        'see their matchmaking wait': queryGuardOperation(
          PERMISSION.matchmakingView
        ),
        'stop waiting for a match': routeGuardOperation(
          PERMISSION.matchmakingStop
        ),
        'change their matchmaking range': routeGuardOperation(
          PERMISSION.matchmakingChangeRange
        ),
        'use people search': queryGuardOperation(PERMISSION.peopleSearch),
      },
      ungoverned: {
        'see the billing plans':
          'no server boundary: the plans are app data, not served',
      },
    }),
    'client gating': accessClientLayer({ tables: BILLING_TABLES }),
  },
});

import { deferredComponent } from '@platform/async-client/deferred-component';
import { defineSubClient } from '@product/app-module-client/client';
import {
  ADMINISTRATION_PATH,
  OBSERVATORY_PATH,
  ONLINE_NOW_PATH,
} from '@product/observatory-shared/observatory-routes';

export const OBSERVATORY_CLIENT = defineSubClient({
  name: 'observatory',
  routes: [
    {
      path: ADMINISTRATION_PATH,
      component: deferredComponent(
        () => import('./admin-dashboard-screen'),
        'AdminDashboardScreen'
      ),
    },
    {
      path: OBSERVATORY_PATH,
      component: deferredComponent(
        () => import('./user-observatory-screen'),
        'UserObservatoryScreen'
      ),
    },
    {
      path: ONLINE_NOW_PATH,
      component: deferredComponent(
        () => import('./online-now-screen'),
        'OnlineNowScreen'
      ),
    },
    {
      path: `${OBSERVATORY_PATH}/live/:sessionId`,
      component: deferredComponent(
        () => import('./live-watch-screen'),
        'LiveWatchScreen'
      ),
    },
  ],
});

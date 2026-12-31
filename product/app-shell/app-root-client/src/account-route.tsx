import { deferredComponent } from '@platform/async-client/deferred-component';
import { createComponent } from 'solid-js';
import { AccountLoading } from './account-route-loading';

export const DeferredAccount = deferredComponent(() => import('./account'), {
  fallback: () => createComponent(AccountLoading, {}),
  whenMissing: 'reach-the-boundary',
});

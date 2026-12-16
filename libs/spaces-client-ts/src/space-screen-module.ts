import { deferredModule } from '@pkgs/async-root-client-ts/deferred-component';

export const SPACE_SCREEN = deferredModule(() => import('./space'));

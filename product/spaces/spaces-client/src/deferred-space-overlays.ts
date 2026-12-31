import { deferredComponent } from '@platform/async-client/deferred-component';
import { UnopenedDialog } from '@product/app-env-client/refused-change-notice';

export const RenameSpaceModal = deferredComponent(
  () => import('./rename-space-modal'),
  'RenameSpaceModal',
  { fallback: () => null, whenMissing: UnopenedDialog }
);

export const SpaceActivitySheet = deferredComponent(
  () => import('./space-activity-sheet'),
  'SpaceActivitySheet',
  { fallback: () => null, whenMissing: UnopenedDialog }
);

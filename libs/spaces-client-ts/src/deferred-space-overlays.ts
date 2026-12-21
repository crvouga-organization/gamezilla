import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';

export const RenameSpaceModal = deferredComponent(
  () => import('./rename-space-modal'),
  'RenameSpaceModal',
  { fallback: () => null }
);

export const SpaceActivitySheet = deferredComponent(
  () => import('./space-activity-sheet'),
  'SpaceActivitySheet',
  { fallback: () => null }
);

import { deferredComponent } from '@platform/async-client/deferred-component';

export const RenameSpaceModal = deferredComponent(
  () => import('./rename-space-modal'),
  'RenameSpaceModal',
  { fallback: () => null, whenMissing: 'say-so' }
);

export const SpaceActivitySheet = deferredComponent(
  () => import('./space-activity-sheet'),
  'SpaceActivitySheet',
  { fallback: () => null, whenMissing: 'say-so' }
);

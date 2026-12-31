import { deferredComponent } from '@platform/async-client/deferred-component';
import { Signal } from '@platform/ui-semantic-client/semantic-status';

export const RenameSpaceModal = deferredComponent(
  () => import('./rename-space-modal'),
  'RenameSpaceModal',
  { fallback: () => <Signal event="opening" />, whenMissing: 'say-so' }
);

export const SpaceActivitySheet = deferredComponent(
  () => import('./space-activity-sheet'),
  'SpaceActivitySheet',
  { fallback: () => <Signal event="opening" />, whenMissing: 'say-so' }
);

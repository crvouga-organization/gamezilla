import { createAttrNamespace } from '@pkgs/attribute-shared-ts/attribute';

const spaceActionsNs = createAttrNamespace('space', 'actions');

export const SPACE_RECENT_ACTIONS_KEY = spaceActionsNs.text('recent', (v) =>
  typeof v === 'string' ? v : ''
).key;

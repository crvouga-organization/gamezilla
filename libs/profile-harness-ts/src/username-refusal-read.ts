import { actorUi } from '@libs/harness-ts/actor-ui';
import type { ProductHarness } from '@libs/harness-ts/harness';
import { bringToFront } from '@libs/harness-ts/observations';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { openUsernameEditor } from './profile-actions';
import { readUsernameSaveFace } from './profile-ui-reads';

const REFUSAL_FACES: Readonly<Record<string, string>> = {
  'it is shorter than 3 characters': 'Username needs at least 3 characters',
  'it is longer than 32 characters': 'Username can have at most 32 characters',
  'it contains characters other than letters, numbers and _':
    'Username can only use letters, numbers, and _',
  'the name is not allowed': 'That username is not allowed',
  'their username was changed recently':
    'You can change your username once every 24 hours.',
  'another person already has that name': 'Username is taken',
};

export async function usernameRefusalShown(
  s: ProductHarness,
  actorId: string,
  reason: string
): Promise<boolean> {
  const expected = REFUSAL_FACES[reason];
  if (expected === undefined)
    throw new Error(`unknown username refusal: ${reason}`);
  await bringToFront(s, actorId);
  const ui = await actorUi(s, actorId);
  if (!(await ui.get(Handles.profileUsernameInput).isVisible())) {
    await Promise.resolve(openUsernameEditor.act(s, actorId));
  }
  return (await readUsernameSaveFace(s, actorId)) === expected;
}

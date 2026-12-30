import '@product/test-world-harness/preload';
import { expect, test } from 'bun:test';
import { joinViaLink, startSpace } from '@product/spaces-harness/space-actions';
import {
  chooseThemeControl,
  enableThemes,
} from '@product/spaces-harness/space-theme-scenario';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';
import { actorPage } from '@product/test-world-harness/actor-page';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { openHarness } from '@product/test-world-harness/open-harness';
import { spacesSystem } from './spaces-system';

test('a guest sees the host apply and reset a theme on the open space home', async () => {
  await using s = await openHarness(spacesSystem, { mode: 'fast' });
  await s.read(enableThemes);
  await s.apply(signInWithGoogle, 'alice');
  await s.read(async (world) => world.actors.get('alice')?.openLink('/'));
  await s.apply(startSpace, 'alice');
  const link = await s.read(readSpaceLink, 'alice');
  if (!link) throw new Error('Missing space link');
  await s.apply(joinViaLink, 'bob', link);
  const guest = await s.read(actorPage, 'bob');
  const theme = () =>
    guest.querySelector('[data-actor="bob"] [data-theme-banner="twilight"]');
  const host = await s.read(actorUi, 'alice');
  await host.get(Handles.spaceSettings).tap();
  await host.get(Handles.spaceMembersClose).expect.visible({ timeoutMs: 3000 });
  await s.read(chooseThemeControl, '[role="tab"]', 'Theme');
  await s.read(chooseThemeControl, '[role="radio"]', 'Twilight');
  expect(theme()).toBeNull();
  await s.read(chooseThemeControl, 'button', 'Apply to space');
  await s.until(() => theme() !== null);
  expect(theme()?.textContent).toBeTruthy();
  await s.read(chooseThemeControl, '[role="radio"]', 'Default');
  await s.read(chooseThemeControl, 'button', 'Reset to default');
  await s.until(() => theme() === null);
  const bob = await s.read(actorUi, 'bob');
  await bob.get(Handles.spaceActive).expect.visible();
  expect(theme()).toBeNull();
}, 30_000);

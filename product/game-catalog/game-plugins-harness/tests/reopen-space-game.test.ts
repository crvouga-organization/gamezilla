import { expect, test } from 'bun:test';
import { CHESS_HARNESS_GAME } from '@product/chess-root-harness/chess-harness-game';
import {
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import { actorPage } from '@product/test-world-harness/actor-page';
import { actorUi } from '@product/test-world-harness/actor-ui';
import {
  signInWithGoogle,
  signInWithGoogleAsAccount,
} from '@product/test-world-harness/auth-actions';
import { visible } from '@product/test-world-harness/observations';
import { otherDevice } from '@product/test-world-harness/platform';
import { focusActor } from '@product/test-world-harness/shell-actions';
import {
  closeSpaceScreen,
  joinViaLink,
  startSpace,
} from '@product/spaces-harness/space-actions';
import {
  cutRoomConnection,
  restoreRoomConnection,
} from '@product/spaces-harness/space-unreachable';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';
import { openConformanceHarness } from './conformance-world';

function watchForGameMenus(page: HTMLElement, game: string) {
  const selector = [Handles.gameMenu(game), Handles.gameChoices]
    .map((id) => `[data-testid="${id}"]`)
    .join(', ');
  const shown = new Set<string | null>();
  const observer = new MutationObserver(() => {
    for (const menu of page.querySelectorAll(selector))
      if (!menu.closest('[hidden], [inert]'))
        shown.add(menu.getAttribute('data-testid'));
  });
  observer.observe(page, {
    subtree: true,
    childList: true,
    attributeFilter: ['hidden', 'inert'],
  });
  return { shown, [Symbol.dispose]: () => observer.disconnect() };
}

// regression: space-reopen-stale-picker
test('reopening a space whose game changed on another device shows loading until the puzzle is ready', async () => {
  await using s = await openConformanceHarness();
  const phone = 'alice';
  const other = otherDevice(phone);
  const game = CHESS_HARNESS_GAME.shared.id;
  await s.apply(signInWithGoogle, phone);
  await s.apply(startSpace, phone);
  const link = await s.read(readSpaceLink, phone);
  if (!link) throw new Error('missing space link');
  await s.apply(signInWithGoogleAsAccount, other, phone);
  await s.apply(joinViaLink, other, link);
  await s.apply(focusActor, phone);
  await s.apply(closeSpaceScreen, phone);
  await s.apply(cutRoomConnection, phone);
  const otherUi = await s.read(actorUi, other);
  await s.apply(focusActor, other);
  await otherUi.get('space-use-this-device').tap();
  await s.apply(pickGame, other, game);
  await s.apply(openGameChoice, other, 'puzzle');
  await otherUi.get(Handles.chessPuzzleStart).tap();
  await otherUi.get(Handles.chessPuzzleBoardFrame).expect.visible();
  await s.apply(focusActor, phone);
  using menus = watchForGameMenus(await s.read(actorPage, phone), game);
  const ui = await s.read(actorUi, phone);
  await ui.get(Handles.spaceLobbyCard(link.slice('/space/'.length))).tap();
  await ui.get(Handles.spaceLoading).expect.visible();
  await s.advanceTime(1_000);
  expect([...menus.shown]).toEqual([]);
  expect(await s.read(visible, phone, [Handles.spaceLoading])).toBe(true);
  await s.apply(restoreRoomConnection, phone);
  await s.until(
    (world) => visible(world, phone, [Handles.chessPuzzleBoardFrame]),
    {
      pred: (shown) => shown,
      maxMs: 15_000,
    }
  );
  expect(await s.read(visible, phone, [Handles.spaceLoading])).toBe(false);
  expect([...menus.shown]).toEqual([]);
}, 120_000);

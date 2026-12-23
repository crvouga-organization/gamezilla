import { afterEach, expect, test } from 'bun:test';
import { SpacesList } from '@product/spaces-client/spaces-list';
import {
  FRIEND_SPACE,
  HOSTED_SPACE,
  JOINED_SPACE,
} from '@product/spaces-client/spaces-story.example';
import { Handles } from '@product/test-ids-shared/handles';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { SpaceCardData } from '@platform/collab-ui-client/space-directory';
import { SpaceCardTestIds } from '@platform/collab-ui-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { flush } from 'solid-js';

afterEach(cleanup);

const NOW_MS = Date.parse('2026-12-09T06:00:00.000Z');
const TWELVE_MINUTES_AGO = '2026-12-09T05:48:00.000Z';

async function mountCard(
  ui: () => JSX.Element,
  size: { width: number; height: number }
): Promise<HTMLElement> {
  const time = createHarnessClock({ startMs: NOW_MS });
  const { container } = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={size}>{ui()}</TaskContext>
    </ClockProvider>
  ));
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
  flush();
  return container;
}

function chooseFromMenu(spaceId: string, entry: string): void {
  if (screen.queryByTestId(entry) === null) openMenu(spaceId);
  fireEvent.click(screen.getByTestId(entry));
  flush();
}

function openMenu(spaceId: string): void {
  fireEvent.click(screen.getByTestId(SpaceCardTestIds.menu(spaceId)));
  flush();
}

test("a joined guest finds Leave and Copy link in the card's menu, never Stop or Rename, and its actions do not open the space", async () => {
  const left: string[] = [];
  const opened: string[] = [];
  const space: SpaceCardData = {
    ...JOINED_SPACE,
    gameTitle: 'Path Puzzles',
    startedAt: TWELVE_MINUTES_AGO,
    canStop: false,
    canLeave: true,
    canRename: false,
  };
  await mountCard(
    () => (
      <SpacesList
        spaces={[space]}
        onOpenSpace={() => opened.push(space.spaceId)}
        cardActions={{
          onStop: () => undefined,
          onLeave: (id) => left.push(id),
          onRename: () => undefined,
          onCopyLink: () => undefined,
        }}
      />
    ),
    { width: 1280, height: 800 }
  );
  expect(
    screen.getByTestId(SpaceCardTestIds.game(space.spaceId)).textContent
  ).toContain('Path Puzzles');
  expect(
    screen.getByTestId(SpaceCardTestIds.startedAt(space.spaceId)).textContent
  ).toContain('Started 12m ago');
  await screen.findByTestId(SpaceCardTestIds.menu(space.spaceId));
  openMenu(space.spaceId);
  expect(screen.queryByTestId(SpaceCardTestIds.stop(space.spaceId))).toBeNull();
  expect(
    screen.queryByTestId(SpaceCardTestIds.rename(space.spaceId))
  ).toBeNull();
  expect(
    screen.getByTestId(SpaceCardTestIds.copyLink(space.spaceId))
  ).toBeTruthy();

  chooseFromMenu(space.spaceId, SpaceCardTestIds.leave(space.spaceId));
  expect(left).toEqual([space.spaceId]);
  expect(opened).toEqual([]);

  fireEvent.click(screen.getByTestId(Handles.spaceLobbyCard(space.spaceId)));
  expect(opened).toEqual([space.spaceId]);
});

test('an unjoined friend space never offers Stop, Leave, or Rename', async () => {
  const space: SpaceCardData = {
    ...FRIEND_SPACE,
    startedAt: TWELVE_MINUTES_AGO,
    canStop: false,
    canLeave: false,
    canRename: false,
  };
  await mountCard(
    () => (
      <SpacesList
        spaces={[space]}
        onOpenSpace={() => undefined}
        cardActions={{
          onStop: () => undefined,
          onLeave: () => undefined,
          onRename: () => undefined,
          onCopyLink: () => undefined,
        }}
      />
    ),
    { width: 1280, height: 800 }
  );
  openMenu(space.spaceId);
  expect(screen.queryByTestId(SpaceCardTestIds.stop(space.spaceId))).toBeNull();
  expect(
    screen.queryByTestId(SpaceCardTestIds.leave(space.spaceId))
  ).toBeNull();
  expect(
    screen.queryByTestId(SpaceCardTestIds.rename(space.spaceId))
  ).toBeNull();
  expect(
    screen.getByTestId(SpaceCardTestIds.copyLink(space.spaceId))
  ).toBeTruthy();
});

test('on a compact screen a hosted space card shows its game, started time, and Stop in its overflow menu', async () => {
  const stopped: string[] = [];
  const opened: string[] = [];
  const hosted: SpaceCardData = {
    ...HOSTED_SPACE,
    gameTitle: 'Path Puzzles',
    startedAt: TWELVE_MINUTES_AGO,
    canStop: true,
    canLeave: false,
    canRename: true,
  };
  await mountCard(
    () => (
      <SpacesList
        spaces={[hosted]}
        onOpenSpace={() => opened.push(hosted.spaceId)}
        cardActions={{
          onStop: (id) => stopped.push(id),
          onLeave: () => undefined,
          onRename: () => undefined,
          onCopyLink: () => undefined,
        }}
      />
    ),
    { width: 390, height: 844 }
  );
  expect(
    screen.getByTestId(SpaceCardTestIds.game(hosted.spaceId)).textContent
  ).toContain('Path Puzzles');
  expect(
    screen.getByTestId(SpaceCardTestIds.startedAt(hosted.spaceId)).textContent
  ).toContain('Started 12m ago');

  fireEvent.click(screen.getByTestId(SpaceCardTestIds.menu(hosted.spaceId)));
  flush();
  expect(
    screen.queryByTestId(SpaceCardTestIds.leave(hosted.spaceId))
  ).toBeNull();
  fireEvent.click(screen.getByTestId(SpaceCardTestIds.stop(hosted.spaceId)));
  expect(stopped).toEqual([hosted.spaceId]);
  expect(opened).toEqual([]);
});

test('on a compact screen a joined guest space card offers Leave without Stop or Rename', async () => {
  const left: string[] = [];
  const opened: string[] = [];
  const joined: SpaceCardData = {
    ...JOINED_SPACE,
    gameTitle: 'Board Arena',
    startedAt: TWELVE_MINUTES_AGO,
    canStop: false,
    canLeave: true,
    canRename: false,
  };
  await mountCard(
    () => (
      <SpacesList
        spaces={[joined]}
        onOpenSpace={() => opened.push(joined.spaceId)}
        cardActions={{
          onStop: () => undefined,
          onLeave: (id) => left.push(id),
          onRename: () => undefined,
          onCopyLink: () => undefined,
        }}
      />
    ),
    { width: 390, height: 844 }
  );
  fireEvent.click(screen.getByTestId(SpaceCardTestIds.menu(joined.spaceId)));
  flush();
  expect(
    screen.queryByTestId(SpaceCardTestIds.stop(joined.spaceId))
  ).toBeNull();
  expect(
    screen.queryByTestId(SpaceCardTestIds.rename(joined.spaceId))
  ).toBeNull();
  fireEvent.click(screen.getByTestId(SpaceCardTestIds.leave(joined.spaceId)));
  expect(left).toEqual([joined.spaceId]);
  expect(opened).toEqual([]);
});

import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { preloadFloatingMenu } from '@platform/design-system-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import type { SpaceCardData } from '@product/collab-ui-client/space-directory';
import { SpaceCardTestIds } from '@product/collab-ui-client/testing';
import { SpacesList } from '@product/spaces-client/spaces-list';
import {
  FRIEND_SPACE,
  HOSTED_SPACE,
  JOINED_SPACE,
} from '@product/spaces-client/spaces-story.example';
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

// Menus open in the same turn as the press; load their panel first.
beforeAll(preloadFloatingMenu);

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
      <TaskContext scope="conversation" viewport={size}>
        {ui()}
      </TaskContext>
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

async function linkOnCard(local: boolean) {
  const [needsLink, setNeedsLink] = createSignal(local);
  const [visible, setVisible] = createSignal(true);
  const result = Promise.withResolvers<void>();
  const copy = mock(async (_id: string) => undefined);
  const prepare = mock(async () => {
    await result.promise;
    setNeedsLink(false);
  });
  const actions = {
    prepareCopyLink: () => (needsLink() ? prepare : undefined),
    onCopyLink: copy,
  };
  await mountCard(
    () => (
      <SpacesList
        spaces={[HOSTED_SPACE]}
        onOpenSpace={() => undefined}
        cardActions={visible() ? actions : undefined}
      />
    ),
    { width: 390, height: 844 }
  );
  const id = HOSTED_SPACE.spaceId;
  await screen.findByTestId(SpaceCardTestIds.menu(id));
  const choose = () => chooseFromMenu(id, SpaceCardTestIds.copyLink(id));
  const settle = async () => {
    for (let turn = 0; turn < 10; turn++) await Promise.resolve();
    flush();
  };
  return { id, copy, prepare, result, choose, settle, setVisible };
}

test('a shared space card copies within the menu press', async () => {
  const { id, copy, prepare, choose, settle } = await linkOnCard(false);
  choose();
  expect(copy).toHaveBeenCalledWith(id);
  expect(prepare).not.toHaveBeenCalled();
  await settle();
  expect(copy).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('toast').textContent).toContain('Link copied');
});

test('a local space card asks for a final Copy press only after promotion succeeds', async () => {
  const { id, copy, prepare, result, choose, settle } = await linkOnCard(true);
  openMenu(id);
  expect(prepare).not.toHaveBeenCalled();
  expect(
    screen.getByTestId(SpaceCardTestIds.copyLink(id)).textContent
  ).toContain('Prepare link');
  choose();
  expect(prepare).toHaveBeenCalledTimes(1);
  expect(copy).not.toHaveBeenCalled();
  expect(screen.getByRole('status', { name: 'Preparing link…' })).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
  result.resolve();
  await settle();
  expect(copy).not.toHaveBeenCalled();
  expect(screen.queryByTestId('toast')).toBeNull();
  expect(screen.getByRole('dialog').textContent).toContain(HOSTED_SPACE.title);
  fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
  expect(copy).toHaveBeenCalledWith(id);
  await settle();
  expect(copy).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('toast').textContent).toContain('Link copied');
});

test('dismissing a ready card link copies nothing and the next press can copy immediately', async () => {
  const { copy, prepare, result, choose, settle } = await linkOnCard(true);
  choose();
  result.resolve();
  await settle();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await settle();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByTestId('toast')).toBeNull();
  expect(copy).not.toHaveBeenCalled();
  choose();
  expect(copy).toHaveBeenCalledTimes(1);
  expect(prepare).toHaveBeenCalledTimes(1);
  await settle();
});

test('the lobby shows a retry for a refused preparation and never claims a copy', async () => {
  const { copy, result, choose, settle } = await linkOnCard(true);
  choose();
  result.reject(new Error('Hosting limit'));
  await settle();
  expect(copy).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByTestId('toast').textContent).toContain("Couldn't prepare");
  expect(screen.getByTestId('toast-retry')).toBeTruthy();
});

test('leaving and returning to the lobby drops a pending copy request', async () => {
  const { copy, choose, result, settle, setVisible } = await linkOnCard(true);
  choose();
  setVisible(false);
  flush();
  setVisible(true);
  flush();
  result.resolve();
  await settle();
  expect(copy).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByTestId('toast')).toBeNull();
  choose();
  expect(copy).toHaveBeenCalledTimes(1);
  await settle();
});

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

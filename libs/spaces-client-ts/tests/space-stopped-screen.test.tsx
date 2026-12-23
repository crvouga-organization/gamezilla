import { afterEach, expect, test } from 'bun:test';
import { SpaceActivitySheet } from '@libs/spaces-client-ts/deferred-space-overlays';
import { lastChosenGame } from '@libs/spaces-client-ts/space-stopped-screen';
import { SpaceStoppedScreenView } from '@libs/spaces-client-ts/space-stopped-screen-view';
import { loadStoredSpaceLog } from '@libs/spaces-client-ts/use-stored-space-log';
import { GameSelected } from '@libs/spaces-shared-ts/games';
import {
  createSpaceFeed,
  type SpaceFeedItem,
} from '@libs/spaces-shared-ts/space-feed';
import {
  MemberJoined,
  SpaceEnded,
} from '@libs/spaces-shared-ts/space-log-messages';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import { keyValueRoomClientKeywords } from '@pkgs/room-root-client-ts/keys';
import { KeyValueClientRoomStorage } from '@pkgs/room-root-client-ts/storage';
import type { LogEntry } from '@pkgs/room-root-shared-ts/types';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

const SPACE = 'c8d5c682-7b29-46d0-aba0-bd50500da0a6';
const GAME = 'a-game';
const NOON = Date.UTC(2026, 11, 10, 12, 0, 0);

const LOG: LogEntry[] = [
  { seq: 1, ts: NOON, event: MemberJoined({ memberId: 'avery' }) },
  { seq: 2, ts: NOON + 1000, event: GameSelected({ game: GAME }) },
  { seq: 3, ts: NOON + 2000, event: SpaceEnded({}) },
];

async function storeLog(spaceId: string, entries: readonly LogEntry[]) {
  const kv = new KvImplInMemory();
  const { committed, queue } = keyValueRoomClientKeywords(spaceId);
  await new KeyValueClientRoomStorage(kv, committed, queue).appendCommitted(
    entries
  );
  return kv;
}

test('a stopped space still reads the log this device kept of it', async () => {
  const kv = await storeLog(SPACE, LOG);
  const entries = await loadStoredSpaceLog(kv, SPACE);
  expect(entries.map((entry) => entry.seq)).toEqual([1, 2, 3]);
  expect(await loadStoredSpaceLog(kv, 'some-other-space')).toEqual([]);
});

test('the stored log tells the game the space was on when it stopped', async () => {
  const kv = await storeLog(SPACE, LOG);
  const items = createSpaceFeed()(await loadStoredSpaceLog(kv, SPACE));
  expect(items.map((item) => item.event.kind)).toEqual([
    'joined',
    'game-chosen',
    'ended',
  ]);
  expect(lastChosenGame(items)).toBe(GAME);
  const cleared = createSpaceFeed()([
    ...LOG,
    { seq: 4, ts: NOON + 3000, event: GameSelected({ game: null }) },
  ]);
  expect(lastChosenGame(cleared)).toBeNull();
  expect(lastChosenGame([])).toBeNull();
});

function Stopped(props: {
  readonly items: readonly SpaceFeedItem[];
  readonly lastGame: string | null;
}) {
  return (
    <SpaceStoppedScreenView
      title="crvouga’s space"
      hostName="crvouga"
      lastGame={props.lastGame}
      items={props.items}
      describe={(item) => ({
        text: `${item.event.kind} #${String(item.seq)}`,
        event: 'arrived',
      })}
      onBackToSpaces={() => undefined}
    />
  );
}

function mount(items: readonly SpaceFeedItem[], lastGame: string | null) {
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext
        viewport={{ width: 390, height: 844 }}
        destination={{
          push: () => undefined,
          replace: () => undefined,
          back: () => undefined,
          canGoBack: () => false,
        }}
      >
        <Stopped items={items} lastGame={lastGame} />
      </TaskContext>
    </ClockProvider>
  ));
}

test('the stopped screen shows the game it was on and its activity, newest first', async () => {
  mount(createSpaceFeed()(LOG), 'A Game');
  expect(
    screen.getByRole('heading', { level: 1, name: 'This space has stopped' })
  ).toBeDefined();
  expect(screen.getByTestId(Handles.spaceStoppedLastGame).textContent).toBe(
    'It stopped while on A Game'
  );
  expect(screen.queryByTestId(Handles.spaceActivityList)).toBeNull();
  const activity = screen.getByTestId(Handles.spaceActivityButton);
  expect(activity.closest('[data-space-row="tools"]')).not.toBeNull();
  fireEvent.click(activity);
  await SpaceActivitySheet.preload();
  flush();
  expect(screen.getByRole('dialog', { name: 'Space activity' })).toBeDefined();
  const rows = [
    ...screen
      .getByTestId(Handles.spaceActivityList)
      .querySelectorAll('[data-component="TimelineEntry"]'),
  ].map((row) => {
    const textOrEmpty = (value: string | null): string => value ?? '';
    return textOrEmpty(row.textContent);
  });
  expect(rows).toHaveLength(3);
  expect(rows[0]).toContain('ended #3');
  expect(rows[2]).toContain('joined #1');
  fireEvent.click(screen.getByTestId(Handles.spaceActivityClose));
  flush();
  expect(screen.queryByTestId(Handles.spaceActivityList)).toBeNull();
  expect(screen.getByTestId(Handles.spaceStoppedBack)).toBeDefined();
});

test('activity kept on this device is offered by name beside the way back', async () => {
  mount(createSpaceFeed()(LOG), null);
  fireEvent.click(screen.getByRole('button', { name: 'See activity' }));
  await SpaceActivitySheet.preload();
  flush();
  expect(screen.getByRole('dialog', { name: 'Space activity' })).toBeDefined();
  expect(
    screen
      .getByTestId(Handles.spaceActivityList)
      .querySelectorAll('[data-component="TimelineEntry"]')
  ).toHaveLength(3);
});

test('with nothing kept on this device the stopped screen is just the notice', () => {
  mount([], null);
  expect(screen.queryByRole('button', { name: 'See activity' })).toBeNull();
  expect(screen.queryByTestId(Handles.spaceStoppedLastGame)).toBeNull();
  expect(screen.queryByTestId(Handles.spaceActivityList)).toBeNull();
  expect(screen.getByTestId(Handles.spaceStoppedBack)).toBeDefined();
});

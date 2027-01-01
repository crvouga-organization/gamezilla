import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import type { SpaceCardData } from '@product/collab-ui-client/space-directory';
import { SpacesList } from '@product/spaces-client/spaces-list';
import {
  FRIEND_SPACE,
  HOSTED_SPACE,
  JOINED_SPACE,
} from '@product/spaces-client/spaces-story.example';
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

const NOW_MS = Date.parse('2026-12-09T06:00:00.000Z');
const TWELVE_MINUTES_AGO = '2026-12-09T05:48:00.000Z';
const PHONE = 390;
const DESKTOP = 1280;

type Line = {
  readonly words: readonly string[];
  readonly faces: number;
  readonly overflow: string | null;
};

const words = (...said: string[]): Line => ({
  words: said,
  faces: 0,
  overflow: null,
});

async function linesUnderTitle(
  space: SpaceCardData,
  width: number = PHONE
): Promise<Line[]> {
  const time = createHarnessClock({ startMs: NOW_MS });
  const { container } = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={{ width, height: 844 }}>
        <SpacesList spaces={[space]} onOpenSpace={() => undefined} />
      </TaskContext>
    </ClockProvider>
  ));
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
  flush();
  const record = container.querySelector(
    `[data-testid="${Handles.spaceLobbyCard(space.spaceId)}"]`
  );
  const [, ...lines] = [...(record?.lastElementChild?.children ?? [])];
  return lines.map((line) => {
    const group = line.querySelector('[data-component="AvatarGroup"]');
    return {
      words: [...line.querySelectorAll('p.textCaption')]
        .filter((p) => p.closest('[data-component="AvatarGroup"]') === null)
        .map((p) => (p.textContent ?? '').trim()),
      faces: group?.querySelectorAll('[data-component="Avatar"]').length ?? 0,
      overflow:
        group === null
          ? null
          : (group.lastElementChild?.textContent ?? '').trim() || null,
    };
  });
}

// regression: space-lobby-card-three-grey-lines
test('a space the viewer hosts shows only who is in it under its title, never "Hosted by you"', async () => {
  expect(await linesUnderTitle(HOSTED_SPACE)).toEqual([
    { words: [], faces: HOSTED_SPACE.guests.length, overflow: null },
  ]);
});

// regression: space-lobby-card-three-grey-lines
test('the game joins the host line and the start time joins the faces, so a card never grows a third line', async () => {
  const playing = { gameTitle: 'Chess', startedAt: TWELVE_MINUTES_AGO };
  expect(await linesUnderTitle({ ...HOSTED_SPACE, ...playing })).toEqual([
    words('Chess'),
    {
      words: ['Started 12m ago'],
      faces: HOSTED_SPACE.guests.length,
      overflow: null,
    },
  ]);
  cleanup();
  expect(await linesUnderTitle({ ...JOINED_SPACE, ...playing })).toEqual([
    words('Hosted by sam · Chess'),
    { words: ['Started 12m ago'], faces: 3, overflow: '+3' },
  ]);
});

test('a space with only its host in it says so; a phone row has no room for the start time beside it', async () => {
  const alone = { ...FRIEND_SPACE, startedAt: TWELVE_MINUTES_AGO };
  expect(await linesUnderTitle(alone)).toEqual([
    words('Hosted by robin_42'),
    words('No one else here'),
  ]);
  cleanup();
  expect(await linesUnderTitle(alone, DESKTOP)).toEqual([
    words('Hosted by robin_42'),
    words('No one else here', 'Started 12m ago'),
  ]);
});

test('a card that cannot say who is in its space says nothing about it', async () => {
  expect(await linesUnderTitle({ ...FRIEND_SPACE, hostHere: false })).toEqual([
    words('Hosted by robin_42'),
  ]);
});

test.each([PHONE, DESKTOP])(
  'a solo space names its device limit without adding another line at width %i',
  async (width) => {
    const solo = {
      ...HOSTED_SPACE,
      localOnly: true,
      hostHere: false,
      guests: [],
      gameTitle: 'Hearts',
      startedAt: TWELVE_MINUTES_AGO,
    };
    expect(await linesUnderTitle(solo, width)).toEqual([
      words('Hearts'),
      width === PHONE
        ? words('On this device only')
        : words('On this device only', 'Started 12m ago'),
    ]);
    expect(
      screen.getByRole('button', {
        name: /^Open space Friday game night.*On this device only/,
      })
    ).toBeTruthy();
    cleanup();
    await linesUnderTitle({ ...solo, localOnly: false, hostHere: true }, width);
    expect(screen.queryByText('On this device only')).toBeNull();
    expect(screen.getByText('No one else here')).toBeTruthy();
    expect(
      screen.getByRole('button', {
        name: /^Open space Friday game night.*No one else here/,
      })
    ).toBeTruthy();
  }
);

// regression: space-lobby-guest-line-breaks-mid-list
// regression: space-lobby-host-and-guests-truncate-together
test('the host is its own line; the guests are a few faces and a count', async () => {
  expect(await linesUnderTitle(JOINED_SPACE)).toEqual([
    words('Hosted by sam'),
    {
      words: [],
      faces: 3,
      overflow: `+${JOINED_SPACE.guests.length - 1 - 3}`,
    },
  ]);
});

test('a desktop card has room to name who is there beside their faces', async () => {
  expect(await linesUnderTitle(JOINED_SPACE, DESKTOP)).toEqual([
    words('Hosted by sam'),
    { words: ['jordan_plays and 5 others'], faces: 3, overflow: '+3' },
  ]);
});

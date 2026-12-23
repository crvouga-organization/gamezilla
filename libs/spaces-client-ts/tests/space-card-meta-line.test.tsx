import { afterEach, expect, test } from 'bun:test';
import { SpacesList } from '@libs/spaces-client-ts/spaces-list';
import {
  FRIEND_SPACE,
  HOSTED_SPACE,
  JOINED_SPACE,
} from '@libs/spaces-client-ts/spaces-story.example';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import type { SpaceCardData } from '@pkgs/collab-ui-client-ts/space-directory';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';

import { cleanup } from '@solidjs/testing-library';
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
        .map((p) => {
          const textOrEmpty = (value: string | null): string => value ?? '';
          return textOrEmpty(p.textContent).trim();
        }),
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

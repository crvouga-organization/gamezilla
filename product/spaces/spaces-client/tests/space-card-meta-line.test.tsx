import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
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

import { cleanup, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

const NOW_MS = Date.parse('2026-12-09T06:00:00.000Z');
const TWELVE_MINUTES_AGO = '2026-12-09T05:48:00.000Z';
const PHONE = 390;
const DESKTOP = 1280;

type CardFacts = {
  readonly text: string;
  readonly faces: number;
  readonly overflow: string | null;
  readonly game: string | null;
  readonly startedAt: string | null;
};

async function cardFacts(
  space: SpaceCardData,
  width: number = PHONE
): Promise<CardFacts> {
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
  const group = record?.querySelector('[data-component="AvatarGroup"]') ?? null;
  const gameEl = container.querySelector(
    `[data-testid="${SpaceCardTestIds.game(space.spaceId)}"]`
  );
  const startedEl = container.querySelector(
    `[data-testid="${SpaceCardTestIds.startedAt(space.spaceId)}"]`
  );
  return {
    text: (record?.textContent ?? '').trim(),
    faces: group?.querySelectorAll('[data-component="Avatar"]').length ?? 0,
    overflow:
      group === null
        ? null
        : (group.lastElementChild?.textContent ?? '').trim() || null,
    game: gameEl?.textContent?.trim() ?? null,
    startedAt: startedEl?.textContent?.trim() ?? null,
  };
}

// regression: space-lobby-card-three-grey-lines
test('a space the viewer hosts shows who is in it without saying "Hosted by you"', async () => {
  const facts = await cardFacts(HOSTED_SPACE);
  expect(facts.text).not.toContain('Hosted by you');
  expect(facts.faces).toBe(HOSTED_SPACE.guests.length);
  expect(facts.overflow).toBeNull();
});

// regression: space-lobby-card-three-grey-lines
test('a preview card shows game, host, participant faces, and start time cleanly', async () => {
  const playing = { gameTitle: 'Chess', startedAt: TWELVE_MINUTES_AGO };
  const hosted = await cardFacts({ ...HOSTED_SPACE, ...playing });
  expect(hosted.game).toBe('Chess');
  expect(hosted.startedAt).toBe('Started 12m ago');
  expect(hosted.faces).toBe(HOSTED_SPACE.guests.length);
  cleanup();

  const joined = await cardFacts({ ...JOINED_SPACE, ...playing });
  expect(joined.game).toBe('Chess');
  expect(joined.text).toContain('Hosted by sam');
  expect(joined.startedAt).toBe('Started 12m ago');
  expect(joined.faces).toBe(3);
  expect(joined.overflow).toBe('+3');
});

test.each([PHONE, DESKTOP])(
  'a space with only its host shows the host, empty-room note, and start time at width %i',
  async (width) => {
    const alone = { ...FRIEND_SPACE, startedAt: TWELVE_MINUTES_AGO };
    const facts = await cardFacts(alone, width);
    expect(facts.text).toContain('Hosted by robin_42');
    expect(facts.text).toContain('No one else here');
    expect(facts.startedAt).toBe('Started 12m ago');
  }
);

test('a card that cannot say who is in its space omits guest presence copy', async () => {
  const facts = await cardFacts({ ...FRIEND_SPACE, hostHere: false });
  expect(facts.text).toContain('Hosted by robin_42');
  expect(facts.text).not.toContain('No one else here');
  expect(facts.faces).toBe(0);
});

test.each([PHONE, DESKTOP])(
  'a solo space names its device limit at width %i',
  async (width) => {
    const solo = {
      ...HOSTED_SPACE,
      localOnly: true,
      hostHere: false,
      guests: [],
      gameTitle: 'Hearts',
      startedAt: TWELVE_MINUTES_AGO,
    };
    const facts = await cardFacts(solo, width);
    expect(facts.game).toBe('Hearts');
    expect(facts.text).toContain('On this device only');
    expect(facts.startedAt).toBe('Started 12m ago');
    expect(
      screen.getByRole('button', {
        name: /^Open space Friday game night.*On this device only/,
      })
    ).toBeTruthy();
    cleanup();

    await cardFacts({ ...solo, localOnly: false, hostHere: true }, width);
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
test.each([PHONE, DESKTOP])(
  'joined space preview card shows host, participant faces, overflow count, and guest summary at width %i',
  async (width) => {
    const facts = await cardFacts(JOINED_SPACE, width);
    expect(facts.text).toContain('Hosted by sam');
    expect(facts.text).toContain('jordan_plays and 5 others');
    expect(facts.faces).toBe(3);
    expect(facts.overflow).toBe(`+${JOINED_SPACE.guests.length - 1 - 3}`);
  }
);

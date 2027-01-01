import type { Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';

const LOBBY = [
  'screens-matchmaking-home--find-opponent',
  'data-testid=multiplayer-find',
] as const;
const PUZZLES = [
  'screens-puzzle-feed-setup--ready',
  'data-testid=puzzle-feed-start',
] as const;
const FRIEND_GAME = [
  'screens-game-sessions-setup--host-ready-to-start',
  'data-testid=game-session-start',
] as const;
const REGISTRATION = [
  'screens-history-tournaments--registration-as-host',
  'data-testid=tournament-start',
] as const;

const OTHER_SCREENS = [
  FRIEND_GAME,
  ['screens-game-sessions-home--no-game', 'data-testid=game-session-create'],
  ['screens-game-sessions-home--play-bot', 'data-testid=game-session-start'],
  [
    'screens-history-tournaments--new-round-robin',
    'data-testid=tournament-create',
  ],
  REGISTRATION,
  [
    'screens-puzzle-feed-in-a-space--daily-puzzle',
    'data-testid=puzzle-feed-daily',
  ],
  [
    'screens-puzzle-challenges--first-sprint',
    'role=button[name="Start 60-second sprint"]',
  ],
  ['screens-puzzle-feed-import--in-a-space', 'data-testid=puzzle-load-start'],
  [
    'screens-puzzle-feed-import--ready-to-load',
    'data-testid=puzzle-load-start',
  ],
  ['screens-puzzle-packs-edition--puzzle', 'role=button[name="Play"]'],
  ['screens-profile-details--filled', 'role=button[name="Save details"]'],
] as const;

type Screen = readonly [story: string, command: string];

const SMALL_PHONE = { width: 320, height: 568 };
const PHONE = { width: 390, height: 844 };
const LAPTOP = { width: 1440, height: 900 };
const DESKTOP = { width: 1440, height: 1100 };
const SHORT_DESKTOP = { width: 1440, height: 480 };
const ROOM_FOR_A_STATUS_LINE = 104;

type Place = {
  readonly scrollsAway: boolean;
  readonly belowSlot: number;
  readonly afterContent: number;
};

async function open(page: Page, [story]: Screen): Promise<void> {
  await page.goto(`/iframe.html?id=${story}&viewMode=story`);
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
}

async function placeOf(page: Page, screen: Screen): Promise<Place> {
  await open(page, screen);
  const [story, main] = screen;
  const command = page.locator(main);
  await expect(command).toBeVisible();
  const measured = await command.evaluate((element) => {
    const slot = element.closest('footer, [data-component="ScreenFooter"]');
    const before = slot?.previousElementSibling;
    if (!slot || !before) return null;
    const content =
      before.querySelector('[data-component="ScrollViewContent"]')
        ?.lastElementChild ?? before;
    const end = Math.min(
      content.getBoundingClientRect().bottom,
      before.getBoundingClientRect().bottom
    );
    return {
      scrollsAway: element.closest('.scroll') !== null,
      belowSlot: Math.round(
        window.innerHeight - slot.getBoundingClientRect().bottom
      ),
      afterContent: Math.round(element.getBoundingClientRect().top - end),
    };
  });
  if (measured === null)
    throw new Error(`${story}: the main command is loose in the content`);
  return measured;
}

async function expectTheOnePlace(page: Page, screen: Screen): Promise<void> {
  await page.setViewportSize(PHONE);
  expect(await placeOf(page, screen)).toMatchObject({
    scrollsAway: false,
    belowSlot: 0,
  });
  await page.setViewportSize(DESKTOP);
  const { afterContent } = await placeOf(page, screen);
  expect(afterContent).toBeGreaterThanOrEqual(0);
  expect(afterContent).toBeLessThanOrEqual(ROOM_FOR_A_STATUS_LINE);
}

// regression: main-command-in-two-places
test('a lobby and a puzzle screen show their main command in the same place', async ({
  page,
}) => {
  await expectTheOnePlace(page, LOBBY);
  await expectTheOnePlace(page, PUZZLES);
});

for (const screen of OTHER_SCREENS) {
  test(`${screen[0]} shows its main command in that place too`, async ({
    page,
  }) => {
    await expectTheOnePlace(page, screen);
  });
}

test('a lobby longer than a wide window keeps its main command in view', async ({
  page,
}) => {
  await page.setViewportSize(SHORT_DESKTOP);
  const place = await placeOf(page, FRIEND_GAME);
  expect(place.scrollsAway).toBe(false);
  expect(place.belowSlot).toBeGreaterThanOrEqual(0);
});

test('storybook integration: a small phone shows both ready players and the command to start', async ({
  page,
}) => {
  await page.setViewportSize(SMALL_PHONE);
  await open(page, [
    'screens-game-sessions-setup--host-with-options',
    'data-testid=game-session-start',
  ]);
  const seats = page.getByText('Ready', { exact: true });
  await expect(seats).toHaveCount(2);
  await expect(seats.first()).toBeInViewport({ ratio: 1 });
  await expect(seats.last()).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('game-session-start')).toBeInViewport({
    ratio: 1,
  });
  await expect(page.getByTestId('game-session-ready')).toBeInViewport({
    ratio: 1,
  });
});

test('storybook integration: on a short phone both invitation choices name the inviter and the side', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 454 });
  await open(page, [
    'screens-game-sessions-setup--invited-to-play',
    'data-testid=game-session-black-accept',
  ]);
  const invitation = page.getByTestId('game-session-black-invitation');
  const details = 'avery invites you to play Yellow diamond.';
  await expect(invitation).toHaveText(details);
  await expect(invitation).toBeInViewport({ ratio: 1 });
  const accept = page.getByRole('button', { name: 'Accept', exact: true });
  const decline = page.getByRole('button', { name: 'Decline', exact: true });
  for (const button of [accept, decline]) {
    await expect(button).toHaveAccessibleDescription(details);
    await expect(button).toBeInViewport({ ratio: 1 });
  }
  await accept.focus();
  await page.keyboard.press('Tab');
  await expect(decline).toBeFocused();
  await expect(invitation).toBeInViewport({ ratio: 1 });
});

test('storybook integration: a small phone keeps the reason for a blocked start in view', async ({
  page,
}) => {
  await page.setViewportSize(SMALL_PHONE);
  await open(page, [
    'screens-game-sessions-setup--invitation-pending',
    'data-testid=game-session-start',
  ]);
  const message = page.getByTestId('game-session-startable');
  await expect(message).toContainText(
    'Waiting for the invited player to accept.'
  );
  await expect(message).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('game-session-start')).toBeDisabled();
});

test('a question asked above the main commands is whole in view', async ({
  page,
}) => {
  for (const size of [SMALL_PHONE, PHONE, LAPTOP]) {
    await page.setViewportSize(size);
    await open(page, REGISTRATION);
    await expect(page.getByTestId('tournament-confirm')).toBeInViewport({
      ratio: 1,
    });
  }
});

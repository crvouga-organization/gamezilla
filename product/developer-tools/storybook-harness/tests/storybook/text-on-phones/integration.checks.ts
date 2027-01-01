import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../../storybook/browser-test';
import { cutCard, drawnWords, splitWords } from './readings';

test.use({ hasTouch: true });

type Screen = readonly [width: number, height: number];

const NARROW: Screen = [320, 568];
const STUDY = 'screens-games-chess-study--';
const RELAY = 'screens-games-sokoban-relay--';
const PUBLISH = 'screens-puzzle-packs-builder-publish--republish-denied';

async function show(page: Page, story: string, [width, height]: Screen) {
  await page.setViewportSize({ width, height });
  await page.goto(`/iframe.html?id=${story}&viewMode=story`);
  await expect(page.locator('#storybook-root')).toHaveAttribute(
    'data-story-ready',
    'true'
  );
  await page.evaluate(() => document.fonts.ready);
}

async function expectWholeWords(places: Locator) {
  await expect(places.first()).toBeAttached();
  expect(await places.evaluateAll(splitWords)).toEqual([]);
}

async function boardTop(page: Page) {
  const board = await page.getByTestId('relay-board').boundingBox();
  if (!board) throw new Error('Expected the relay board');
  return board.y;
}

// regression: study-done-button-is-an-empty-box
test('storybook integration: the way out of a chess study says Done on phones and tablets', async ({
  page,
}) => {
  for (const screen of [NARROW, [390, 664], [768, 1024]] as const) {
    await show(page, `${STUDY}variation-with-hint`, screen);
    const done = page.getByRole('button', { name: 'Done', exact: true });
    await expect(done).toBeInViewport({ ratio: 0.99 });
    expect(await done.evaluate(drawnWords)).toBe('Done');
  }
});

// regression: chess-study-panel-hides-its-last-lines
test('storybook integration: the panel of a chess study shows all of its lines on phones', async ({
  page,
}) => {
  for (const story of ['variation-with-hint', 'computer-reply-failed'])
    for (const screen of [
      [375, 629],
      [390, 664],
      [414, 714],
    ] as const) {
      await show(page, `${STUDY}${story}`, screen);
      const panel = page.locator('[data-game-slot="companion"]');
      await expect(panel).toBeVisible();
      const hidden = await panel.evaluate(
        (element) => element.scrollHeight - element.clientHeight
      );
      expect(hidden, `${story} at ${screen.join('x')}`).toBeLessThanOrEqual(1);
    }
});

// regression: relay-companion-cut-in-half
test('storybook integration: a blocked step in the relay shows the whole hint and leaves the board in place', async ({
  page,
}) => {
  for (const screen of [NARROW, [390, 664], [768, 1024]] as const) {
    await show(page, `${RELAY}together`, screen);
    await page.getByTestId('relay-board').focus();
    const before = await boardTop(page);
    await page.keyboard.press('ArrowUp');
    await expect(page.getByText('Blocked. Check the path.')).toBeInViewport({
      ratio: 0.99,
    });
    const slot = page.locator('[data-game-slot="companion"]');
    await expect(slot).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Twin lanes' })
    ).toBeAttached();
    expect(await slot.evaluate(cutCard), screen.join('x')).toEqual([]);
    expect(await boardTop(page), screen.join('x')).toBe(before);
  }
});

for (const story of [
  'chess-board--checkmate-won',
  'connect-four-board--won',
  'light-cycles-stage--finished',
  'pong-stage--finished',
]) {
  test(`storybook integration: a short phone keeps Show result fully visible in ${story}`, async ({
    page,
  }) => {
    await show(page, `screens-games-${story}`, [320, 454]);
    const close = page.getByTestId('game-result-close');
    if (await close.isVisible()) await close.click();
    const result = page.getByRole('button', { name: 'Show result' });
    await expect(result).toBeInViewport({ ratio: 1 });
    const board = page.locator('[data-game-board]');
    const before = await board.boundingBox();
    await result.click();
    await expect(close).toBeVisible();
    await close.click();
    await expect(result).toBeInViewport({ ratio: 1 });
    expect(await board.boundingBox()).toEqual(before);
  });
}

// regression: puzzle-result-unreachable-on-phones
test('storybook integration: a solved puzzle keeps its result and its companion within reach on phones', async ({
  page,
}) => {
  for (const screen of [
    NARROW,
    [375, 553],
    [390, 664],
    [390, 844],
    [768, 1024],
  ] as const) {
    await show(page, 'screens-games-sokoban-puzzle--shorter-walk', screen);
    const slot = page.locator('[data-game-slot="companion"]');
    expect(await slot.evaluate(cutCard), screen.join('x')).toEqual([]);
    const result = page.getByRole('button', { name: 'Show result' });
    await expect(result).toBeInViewport({ ratio: 0.9 });
    await result.click();
    await expect(page.getByRole('dialog')).toBeVisible();
  }
});

// regression: command-bar-measures-every-command-alike
test('storybook integration: commands beside a rematch offer keep their words whole and on the screen', async ({
  page,
}) => {
  for (const [story, screen] of [
    ['screens-matchmaking-live-match--rematch-offered', NARROW],
    ['screens-matchmaking-live-match--rematch-offered', [360, 640]],
    ['screens-matchmaking-live-match--rematch-offered', [390, 664]],
    [`${RELAY}solved`, NARROW],
  ] as const) {
    await show(page, story, screen);
    const labels = page.locator(
      '[data-command-part="row"] [data-button-label]:visible'
    );
    await expectWholeWords(labels);
    for (const label of await labels.all()) {
      const box = await label.boundingBox();
      expect(box ? box.y + box.height : 0).toBeLessThanOrEqual(screen[1]);
    }
  }
});

// regression: notice-runs-off-narrow-phones
test('storybook integration: the notice about a verified account stays on narrow phones', async ({
  page,
}) => {
  for (const screen of [NARROW, [360, 640]] as const) {
    await show(page, PUBLISH, screen);
    const notice = page.locator('[data-component="ActionNotice"]').first();
    await expect(notice).toBeVisible();
    const box = await notice.boundingBox();
    expect(box ? box.x + box.width : 0).toBeLessThanOrEqual(screen[0]);
  }
});

// regression: publish-steps-split-their-names
test('storybook integration: the publish steps keep their names whole on a 320px phone', async ({
  page,
}) => {
  await show(page, PUBLISH, NARROW);
  await expectWholeWords(page.getByTestId('content-publication-steps'));
});

// regression: review-table-splits-its-words
test('storybook integration: the review table keeps grades and percentages whole on narrow phones', async ({
  page,
}) => {
  for (const screen of [NARROW, [360, 640]] as const) {
    await show(page, 'screens-history-review--report', screen);
    await expectWholeWords(
      page.locator(
        '[data-component="ReviewReport"] :is(th[scope="row"], td):visible'
      )
    );
  }
});

// regression: daily-puzzle-names-squeezed
test('storybook integration: the games of the daily puzzles keep their names whole on a 320px phone', async ({
  page,
}) => {
  await show(page, 'screens-daily-puzzles--today', NARROW);
  await expectWholeWords(page.getByTestId('daily-puzzle-today-example-game'));
});

// regression: remove-person-splits-its-word
test('storybook integration: the people list keeps its actions whole on a 320px phone', async ({
  page,
}) => {
  await show(page, 'screens-game-sessions-home--invite-from-people', NARROW);
  await expectWholeWords(
    page.getByRole('dialog').getByRole('button', { name: /^Remove / })
  );
});

// regression: invite-buttons-scattered-in-people-list
test('storybook integration: everyone’s Invite stands at the end of the row, above Remove', async ({
  page,
}) => {
  for (const screen of [NARROW, [390, 844], [1440, 900]] as const) {
    await show(page, 'screens-game-sessions-home--invite-from-people', screen);
    const people = page.getByRole('dialog').getByRole('listitem');
    const ends = async (name: RegExp) =>
      await people.getByRole('button', { name }).evaluateAll((buttons) =>
        buttons.map((button) => {
          const row = button.closest('li')?.getBoundingClientRect();
          return Math.round(
            (row?.right ?? 0) - button.getBoundingClientRect().right
          );
        })
      );
    const invites = await ends(/^Invite /);
    expect(invites, screen.join('x')).toHaveLength(2);
    expect(Math.max(...invites), screen.join('x')).toBeLessThanOrEqual(24);
    expect(await ends(/^Remove /), screen.join('x')).toEqual(invites);
  }
});

// regression: long-name-runs-out-of-people-list
test('storybook integration: a long name stays inside the list of people', async ({
  page,
}) => {
  for (const screen of [NARROW, [390, 844], [1440, 900]] as const) {
    await show(page, 'screens-spaces-members--long-content', screen);
    const row = page
      .getByRole('dialog')
      .getByRole('listitem')
      .filter({ hasText: 'a_really_long_username' });
    const card = await row.boundingBox();
    const name = await row.getByText('a_really_long_username').boundingBox();
    if (!card || !name) throw new Error('Expected the person with a long name');
    expect(name.x + name.width, screen.join('x')).toBeLessThan(
      card.x + card.width
    );
  }
});

// regression: editor-size-fields-hide-their-numbers
test('storybook integration: the size fields of the Sokoban editor show their numbers on a tablet', async ({
  page,
}) => {
  for (const screen of [
    [768, 1024],
    [820, 1180],
  ] as const) {
    await show(page, 'screens-games-sokoban-editor--shrunk-board', screen);
    const size = page.getByTestId('sokoban-size');
    await expectWholeWords(size);
    const fields = size.getByRole('textbox');
    await expect(fields).toHaveCount(2);
    for (const field of await fields.all()) {
      const box = await field.boundingBox();
      expect(box?.width ?? 0, screen.join('x')).toBeGreaterThan(64);
    }
  }
});

import { afterEach, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { compileCssModule } from '@platform/bun-test-solid-client/css-module';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { ArtPlaceholder } from '@platform/ui-semantic-client/semantic-identity';
import {
  type GameMenuChoice,
  GameMenuScreen,
} from '@product/game-ui-client/game-menu-screen';
import { cleanup, fireEvent, waitFor } from '@solidjs/testing-library';
import { render } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

test('GameMenuScreen keeps existing choice buttons connected when choices refresh with updated status', () => {
  const [status, setStatus] = createSignal<string | undefined>(
    'Searching for an opponent…'
  );
  const [lessonStatus, setLessonStatus] = createSignal<string | undefined>(
    undefined
  );
  const [opening, setOpening] = createSignal<string | undefined>(undefined);
  let clicks = 0;

  const choices = (): readonly GameMenuChoice[] => [
    {
      key: 'multiplayer',
      title: 'Find a match',
      status: status(),
      destination: 'matchmaking',
      dataSet: { testid: 'game-choice-multiplayer' },
      onClick: () => {
        clicks += 1;
      },
    },
    {
      key: 'how-to-play',
      title: 'How to play',
      status: lessonStatus(),
      destination: 'instructions',
      dataSet: { testid: 'game-choice-how-to-play' },
      onClick: () => undefined,
    },
  ];

  const { getByTestId } = renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
      <GameMenuScreen
        screenId="game-home"
        title="Chess"
        gameId="chess"
        choices={choices()}
        opening={opening()}
      />
    </ThemeProvider>
  ));

  const before = getByTestId('game-choice-multiplayer');
  before.focus();
  setOpening('multiplayer');
  setStatus(undefined);
  setLessonStatus('1 of 13 lessons complete');
  flush();

  expect(getByTestId('game-choice-multiplayer')).toBe(before);
  expect(before.isConnected).toBe(true);
  expect(document.activeElement).toBe(before);
  expect(before.getAttribute('aria-busy')).toBe('true');
  setOpening(undefined);
  flush();
  expect(before.hasAttribute('aria-busy')).toBe(false);
  expect(document.activeElement).toBe(before);

  fireEvent.click(before);
  expect(clicks).toBe(1);
});

test('support choices keep their activity and reserved status line when a choice is briefly unresolved (regression: game-menu-support-activity-stable)', () => {
  const [status, setStatus] = createSignal<string | undefined>(undefined);
  const choices = (): readonly GameMenuChoice[] => [
    {
      key: 'how-to-play',
      title: 'How to play',
      status: status(),
      destination: 'instructions',
      dataSet: { testid: 'game-choice-how-to-play' },
      onClick: () => undefined,
    },
    {
      key: 'settings',
      title: 'Settings',
      destination: 'settings',
      dataSet: { testid: 'game-choice-settings' },
      onClick: () => undefined,
    },
  ];

  const { getByTestId } = renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
      <GameMenuScreen
        screenId="game-home"
        title="Chess"
        gameId="chess"
        choices={choices()}
      />
    </ThemeProvider>
  ));

  const howToPlay = getByTestId('game-choice-how-to-play');
  const settings = getByTestId('game-choice-settings');
  expect(howToPlay.closest('li')?.dataset['activity']).toBe('support');
  expect(settings.closest('li')?.dataset['activity']).toBe('support');
  expect(howToPlay.querySelector('[class*="statusSlot"]')).not.toBeNull();
  const reserved = howToPlay.getBoundingClientRect().height;

  setStatus('1 of 13 lessons complete');
  flush();

  expect(getByTestId('game-choice-how-to-play')).toBe(howToPlay);
  expect(howToPlay.closest('li')?.dataset['activity']).toBe('support');
  expect(howToPlay.textContent).toContain('1 of 13 lessons complete');
  expect(howToPlay.getBoundingClientRect().height).toBe(reserved);
});

test('menu titles start beside the artwork and stay vertically centered without a status', () => {
  const css = readFileSync(
    join(
      import.meta.dirname,
      '../src/game-menu-screen/game-menu-screen.module.css'
    ),
    'utf8'
  );
  const wordsStart = css.indexOf('.words {');
  const words = css.slice(wordsStart, css.indexOf('}', wordsStart));
  expect(words).toContain('justify-content: center;');
  expect(words.replace(/\s+/g, ' ')).toContain(
    'var(--ui-text-title-leading, 1.5rem) + var(--ui-text-caption-leading, 1.25rem)'
  );
  const tileStart = css.indexOf('.tile {');
  expect(css.slice(tileStart, css.indexOf('}', tileStart))).toContain(
    'text-align: start;'
  );
  const slotStart = css.indexOf('.statusSlot {');
  expect(slotStart).toBeGreaterThan(-1);
  const slot = css.slice(slotStart, css.indexOf('}', slotStart));
  expect(slot).toContain(
    'max-height: var(--ui-text-caption-leading, 1.25rem);'
  );
  expect(slot).not.toMatch(/\s(?:min-)?height:/);
});

const SUPPORT_TILES = [
  'game-choice-how-to-play',
  'game-choice-study',
  'game-choice-history',
  'game-choice-settings',
] as const;

function supportChoices(status: string | undefined): readonly GameMenuChoice[] {
  return [
    {
      key: 'how-to-play',
      title: 'How to play',
      status,
      destination: 'instructions',
      dataSet: { testid: 'game-choice-how-to-play' },
      onClick: () => undefined,
    },
    {
      key: 'study',
      title: 'Practice and analysis',
      destination: 'study',
      dataSet: { testid: 'game-choice-study' },
      onClick: () => undefined,
    },
    {
      key: 'history',
      title: 'History and stats',
      destination: 'history',
      dataSet: { testid: 'game-choice-history' },
      onClick: () => undefined,
    },
    {
      key: 'settings',
      title: 'Settings',
      destination: 'settings',
      dataSet: { testid: 'game-choice-settings' },
      onClick: () => undefined,
    },
  ];
}

function supportSlots(getByTestId: (id: string) => HTMLElement) {
  return SUPPORT_TILES.map((id) => {
    const tile = getByTestId(id);
    const slot = tile.querySelector('[class*="statusSlot"]');
    expect(slot).not.toBeNull();
    return { tile, slot };
  });
}

// regression: health-game-menu-settings-tile-collapses
test('support tiles keep their height when a neighbour status line fills in', () => {
  const [status, setStatus] = createSignal<string | undefined>(undefined);
  const { getByTestId } = renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 757 }}>
      <GameMenuScreen
        screenId="game-home"
        title="Chess"
        gameId="chess"
        choices={supportChoices(status())}
      />
    </ThemeProvider>
  ));

  const slots = supportSlots(getByTestId);
  const tileHeights = slots.map(
    ({ tile }) => tile.getBoundingClientRect().height
  );

  setStatus('1 of 13 lessons complete');
  flush();

  for (const [index, id] of SUPPORT_TILES.entries()) {
    const current = present(slots[index], `support tile ${id}`);
    expect(getByTestId(id)).toBe(current.tile);
    expect(current.tile.querySelector('[class*="statusSlot"]')).toBe(
      current.slot
    );
    expect(current.tile.getBoundingClientRect().height).toBe(
      present(tileHeights[index], `support tile height ${id}`)
    );
  }
  expect(getByTestId('game-choice-how-to-play').textContent).toContain(
    '1 of 13 lessons complete'
  );
});

// regression: health-4043-menu-picture-loads-at-another-size
test('a support picture takes the same small room before and after it has loaded', async () => {
  const path = join(
    import.meta.dirname,
    '../src/game-menu-screen/game-menu-screen.module.css'
  );
  const style = document.createElement('style');
  style.textContent = `:root { --ui-icon-size-lg: 24px; } ${compileCssModule(path, readFileSync(path, 'utf8')).css}`;
  document.head.append(style);
  try {
    const { getByTestId } = renderWithI18n(() => (
      <ThemeProvider fixedLayout={{ width: 390, height: 757 }}>
        <GameMenuScreen
          screenId="game-home"
          title="Chess"
          gameId="chess"
          choices={supportChoices(undefined)}
        />
      </ThemeProvider>
    ));
    const picture = () =>
      present(
        getByTestId('game-choice-history').querySelector(
          ':scope > svg, :scope > img'
        ),
        'the picture of the history tile'
      );
    const room = (element: Element) => {
      const { width, height } = getComputedStyle(element);
      return { width, height };
    };

    await waitFor(() => {
      expect(picture().tagName.toLowerCase()).toBe('img');
    });
    expect(room(picture())).toEqual({ width: '24px', height: '24px' });

    const tile = present(picture().parentElement, 'the body of the tile');
    const dispose = render(() => <ArtPlaceholder size="xl" />, tile);
    try {
      const waiting = present(
        tile.querySelector(':scope > svg'),
        'the picture of the history tile before it has loaded'
      );
      expect(room(waiting)).toEqual(room(picture()));
    } finally {
      dispose();
    }
  } finally {
    style.remove();
  }
});

import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { Challenges } from '@pkgs/game-board-ui-client-ts/composition';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { cleanup, screen } from '@solidjs/testing-library';

afterEach(cleanup);

const ENTRIES = [
  { id: 'a', title: 'Dock 01', completed: true, progress: 'Completed' },
  { id: 'b', title: 'Dock 02', completed: false, progress: 'Unplayed' },
  {
    id: 'c',
    title: 'Dock 03',
    completed: false,
    started: true,
    progress: 'In progress',
  },
  { id: 'd', title: 'Dock 04', completed: false, progress: 'Unplayed' },
];

function tag(testId: string): string | null {
  return (
    screen
      .getByTestId(testId)
      .querySelector('[data-label]')
      ?.getAttribute('data-label') ?? null
  );
}

// regression: puzzle-grid-final-and-started-tiles-unlabelled
test('a started puzzle and the final puzzle say so in words, not only colour', () => {
  renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
      <Challenges entries={ENTRIES} resume="b" open={() => undefined} />
    </ThemeProvider>
  ));
  expect(screen.getByTestId('content-pack-puzzle-c').dataset['state']).toBe(
    'started'
  );
  expect(tag('content-pack-puzzle-b')).toBe('Next');
  expect(tag('content-pack-puzzle-c')).toBe('Started');
  expect(tag('content-pack-puzzle-d')).toBe('Final');
  expect(
    screen.getByTestId('content-pack-puzzle-d').getAttribute('aria-label')
  ).toBe('4. Dock 04, Unplayed, final puzzle');
});

import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { cleanup, screen } from '@solidjs/testing-library';
import { WordTileBagContent } from '../src/word-tile-workbench/word-tile-bag';

afterEach(cleanup);

test('letters and words are worth one point or several', () => {
  renderWithI18n(() => (
    <WordTileBagContent
      testId="tiles"
      bagCount={3}
      opponentRackCount={0}
      vowels={1}
      consonants={2}
      blanks={0}
      letters={[
        { symbol: 'E', points: 1, remaining: 1, total: 12, kind: 'vowel' },
        { symbol: 'K', points: 5, remaining: 2, total: 2, kind: 'consonant' },
      ]}
      words={[{ word: 'EA', points: 1, start: 'h8', direction: 'across' }]}
      viewerSeated={false}
    />
  ));
  const label = (letter: string) =>
    screen.getByTestId(`tiles-bag-letter-${letter}`).getAttribute('aria-label');
  expect(label('E')).toBe('E, 1 point, 1 of 12 unseen');
  expect(label('K')).toBe('K, 5 points, 2 of 2 unseen');
  expect(screen.getByText(/2 letters/).textContent).toEndWith('1 point');
});

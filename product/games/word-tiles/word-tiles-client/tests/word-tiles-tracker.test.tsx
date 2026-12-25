import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { WordTilesBoardView } from '@product/word-tiles-client/word-tiles-board-view';
import {
  CAT_AND_TOE,
  STORY_LEXICON,
  STORY_LEXICON_KEY,
} from '@product/word-tiles-client/word-tiles-board-view.example';
import {
  encodePosition,
  newPosition,
} from '@product/word-tiles-shared/word-tiles-position';
import { cleanup, fireEvent } from '@solidjs/testing-library';

afterEach(cleanup);

const MID_GAME = encodePosition({
  ...newPosition(2, STORY_LEXICON_KEY),
  board: CAT_AND_TOE,
  scores: [10, 4],
  bag: 81,
});
const RACK = '11,0,82,98,25,77,69';

test('opens the tile bag tracker showing unseen counts and board words, and sorts the rack', () => {
  const { clock, timers } = createHarnessClock();
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext>
        <WordTilesBoardView
          position={MID_GAME}
          hand={RACK}
          orientation="white"
          interactive
          sound={false}
          syncKey={0}
          onAction={() => undefined}
          setup={null}
          committed={[]}
          commitment={null}
          testId="wt"
          lexicon={STORY_LEXICON}
          onRetryLexicon={() => undefined}
          random={() => 0.5}
        />
      </TaskContext>
    </ClockProvider>
  ));

  const rackOrder = () =>
    Array.from(
      view.getByTestId('wt-rack').querySelectorAll('[data-rack-tile]')
    ).map((el) => el.getAttribute('data-rack-tile'));

  expect(rackOrder()).toEqual(['11', '0', '82', '98', '25', '77', '69']);

  fireEvent.click(view.getByTestId('wt-more'));
  fireEvent.click(view.getByTestId('wt-sort-points'));
  expect(rackOrder()).toEqual(['69', '11', '0', '25', '77', '82', '98']);

  fireEvent.click(view.getByTestId('wt-more'));
  fireEvent.click(view.getByTestId('wt-sort-alpha'));
  expect(rackOrder()).toEqual(['0', '11', '25', '69', '77', '82', '98']);

  fireEvent.click(view.getByTestId('wt-more'));
  fireEvent.click(view.getByTestId('wt-tile-bag'));

  expect(view.getByTestId('wt-tile-bag-panel')).toBeTruthy();
  expect(view.getByTestId('wt-bag-in-bag').textContent).toContain('81');
  expect(view.getByTestId('wt-bag-on-racks').textContent).toContain('7');
  expect(
    view.getByTestId('wt-bag-letter-Q').getAttribute('data-depleted')
  ).toBe('true');
  expect(view.getByTestId('wt-board-words').textContent).toContain('CAT');
  expect(view.getByTestId('wt-board-words').textContent).toContain('TOE');
});

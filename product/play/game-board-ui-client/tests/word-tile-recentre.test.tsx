import { expect, test } from 'bun:test';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import { createSignal, flush } from 'solid-js';
import { WordTileBoard } from '../src/word-tile-board/index';

const CELLS = (['a1', 'b1', 'a2', 'b2'] as const).map((id) => ({
  id,
  letter: '',
  points: null,
  square: null,
  state: 'empty' as const,
  label: `${id}, empty`,
  enabled: true,
}));

function asPhone(): () => void {
  const previous = window.matchMedia;
  window.matchMedia = (query) => {
    const media = previous.call(window, query);
    Object.defineProperty(media, 'matches', {
      configurable: true,
      value: query.includes('639px'),
    });
    return media;
  };
  return () => {
    window.matchMedia = previous;
  };
}

test('a phone board shown whole during the other turn is centred again for the next one', async () => {
  const restore = asPhone();
  const [waiting, wait] = createSignal(false);
  let centred = 0;
  const turn = async (others: boolean) => {
    wait(others);
    flush();
    for (let i = 0; i < 4; i++) await Promise.resolve();
    flush();
  };
  try {
    const view = render(() => (
      <WordTileBoard
        label="Word board"
        testId="board"
        columnLabels={['a', 'b']}
        rowLabels={['1', '2']}
        squareText={() => ''}
        cells={CELLS}
        readOnly={waiting()}
      />
    ));
    Object.defineProperties(view.getByRole('region'), {
      clientWidth: { value: 375 },
      offsetWidth: { value: 375 },
      clientHeight: { value: 249 },
      offsetHeight: { value: 249 },
      scrollLeft: {
        get: () => 0,
        set: () => {
          centred += 1;
        },
      },
      scrollTop: { get: () => 0, set: () => undefined },
    });
    await turn(false);
    expect(centred).toBe(1);
    await turn(true);
    expect(centred).toBe(1);
    await turn(false);
    expect(centred).toBe(2);
    view.unmount();
  } finally {
    restore();
  }
});

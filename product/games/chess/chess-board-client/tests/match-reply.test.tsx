import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AudioPlaybackProvider } from '@platform/sounds-client/contexts';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { createSignal, flush } from 'solid-js';
import { ChessPosition } from '../src/position';
import { BOARD_PX, noopAudio } from './board-fixture';

const WAITING = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
const REPLY = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2';
const ANSWER =
  'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
const look = {
  coordinates: () => false,
  lastMove: () => true,
  legalMoves: () => true,
  autoQueen: () => false,
  animation: () => 'off',
};

test('a Black player facing White submits once when the position and turn arrive together', () => {
  const { clock, timers } = createHarnessClock();
  const [fen, setFen] = createSignal(WAITING);
  const active = () => fen() === REPLY;
  const moves: string[] = [];
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <ThemeProvider>
        <AudioPlaybackProvider value={noopAudio()}>
          <ChessPosition
            activity="match"
            testId="reply"
            player="black"
            fen={fen()}
            fenSyncKey={0}
            orientation="white"
            preferences={look}
            interactive={active()}
            silent
            onMove={(move) => {
              if (!active()) throw new Error('Not Black’s turn');
              moves.push(move.from + move.to);
              setFen(ANSWER);
            }}
          />
        </AudioPlaybackProvider>
      </ThemeProvider>
    </ClockProvider>
  ));
  const host = view.getByTestId('reply');
  host.getBoundingClientRect = () => new DOMRect(0, 0, BOARD_PX, BOARD_PX);
  host.dispatchEvent(new Event('ui-testing:element-layout'));
  flush();
  for (const square of ['b8', 'c6']) {
    host
      .querySelector(`[data-square="${square}"]`)
      ?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
      );
    flush();
  }
  expect(host.textContent).toContain('b8 to c6');
  expect(moves).toEqual([]);
  setFen(REPLY);
  flush();
  expect(moves).toEqual(['b8c6']);
  expect(host.textContent).not.toContain('premove-ghost');
  view.unmount();
});

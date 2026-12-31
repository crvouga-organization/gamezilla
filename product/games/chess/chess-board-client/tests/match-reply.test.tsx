import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AudioPlaybackProvider } from '@platform/sounds-client/contexts';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { createSignal, flush } from 'solid-js';
import { ChessPosition } from '../src/position';
import { BOARD_PX, noopAudio } from './board-fixture';

type Reply = {
  readonly player: 'white' | 'black';
  readonly waiting: string;
  readonly reply: string;
  readonly answer: string;
  readonly squares: readonly [string, string];
};

const KNIGHT_REPLY: Reply = {
  player: 'black',
  waiting: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
  reply: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2',
  answer: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
  squares: ['b8', 'c6'],
};
const CHESS960_CASTLE: Reply = {
  player: 'white',
  waiting: 'bqnnrkrb/pppppppp/8/8/4P3/8/PPPP1PPP/BQNNRKRB b GEge - 0 1 960:3',
  reply: 'bqnnrkrb/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/BQNNRKRB w GEge - 0 2 960:3',
  answer: 'bqnnrkrb/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/BQNNRRKB b ge - 1 2 960:3',
  squares: ['f1', 'g1'],
};
const look = {
  coordinates: () => false,
  lastMove: () => true,
  legalMoves: () => true,
  autoQueen: () => false,
  animation: () => 'off',
};

function expectOneReply(planned: Reply) {
  const { clock, timers } = createHarnessClock();
  const [fen, setFen] = createSignal(planned.waiting);
  const active = () => fen() === planned.reply;
  const moves: string[] = [];
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <ThemeProvider>
        <AudioPlaybackProvider value={noopAudio()}>
          <ChessPosition
            activity="match"
            testId="reply"
            player={planned.player}
            fen={fen()}
            fenSyncKey={0}
            orientation="white"
            preferences={look}
            interactive={active()}
            silent
            onMove={(move) => {
              if (!active()) throw new Error('Not the player’s turn');
              moves.push(move.from + move.to);
              setFen(planned.answer);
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
  for (const square of planned.squares) {
    host
      .querySelector(`[data-square="${square}"]`)
      ?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
      );
    flush();
  }
  expect(host.textContent).toContain(planned.squares.join(' to '));
  expect(moves).toEqual([]);
  setFen(planned.reply);
  flush();
  expect(moves).toEqual([planned.squares.join('')]);
  expect(host.textContent).not.toContain('premove-ghost');
  view.unmount();
}

test('a Black player facing White submits once when the position and turn arrive together', () => {
  expectOneReply(KNIGHT_REPLY);
});

test('a Chess960 castle queued onto the rook is submitted once when the turn arrives', () => {
  expectOneReply(CHESS960_CASTLE);
});

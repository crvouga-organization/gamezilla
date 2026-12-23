import { expect, test } from 'bun:test';
import { QuoridorBoard } from '@libs/quoridor-client-ts/quoridor-board';
import {
  encodeQuoridor,
  newQuoridor,
  playQuoridor,
} from '@libs/quoridor-shared-ts/quoridor';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import {
  FeedbackRecorder,
  TaskContext,
  type UiCue,
} from '@pkgs/ui-semantic-client-ts/testing';

import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush, Show } from 'solid-js';

function mount(listen: boolean) {
  const { clock, timers } = createHarnessClock();
  const [game, setGame] = createSignal(newQuoridor('classic'));
  const heard: UiCue[] = [];
  const play = (action: string) => {
    const next = playQuoridor(game(), action);
    if (!next) throw new Error('Board submitted illegal move ' + action);
    setGame(next);
  };
  const board = () => (
    <QuoridorBoard
      position={encodeQuoridor(game())}
      interactive
      testId="cue"
      orientation="white"
      sound={false}
      syncKey={0}
      setup={null}
      hand={null}
      commitment={null}
      committed={[]}
      onAction={play}
    />
  );
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="content">
        <Show when={listen} fallback={board()}>
          <FeedbackRecorder record={(cue) => heard.push(cue)}>
            {board()}
          </FeedbackRecorder>
        </Show>
      </TaskContext>
    </ClockProvider>
  ));
  const square = (id: string) => view.getByTestId('cue-action-' + id);
  square('a9').getBoundingClientRect = () => new DOMRect(0, 0, 40, 40);
  square('i1').getBoundingClientRect = () => new DOMRect(320, 320, 40, 40);
  const board_ = view.getByTestId('cue');
  const tap = (x: number, y: number) => {
    const contact = { pointerId: 1, button: 0, clientX: x, clientY: y };
    fireEvent.pointerDown(board_, contact);
    fireEvent.pointerUp(board_, contact);
    flush();
  };
  const place = () => {
    fireEvent.click(view.getByTestId('cue-wall-commit'));
    flush();
  };
  return { view, square, game, tap, place, heard };
}

test('releasing a gap leaves the committed wall cue to the game', () => {
  const { tap, place, heard, game } = mount(true);
  tap(148, 200);
  expect(heard).toEqual([]);
  place();
  expect(game().actions).toEqual(['d4h']);
  expect(heard).toEqual(['press-primary']);
});

test('stepping the pawn is a committed move the game cues, so the board is silent', () => {
  const { square, game, heard } = mount(true);
  fireEvent.click(square('e2'));
  flush();
  expect(game().actions).toEqual(['e2']);
  expect(heard).toEqual([]);
});

test('pressing a square the pawn cannot reach changes nothing and sounds nothing from the board', () => {
  const { square, game, heard } = mount(true);
  fireEvent.click(square('a1'));
  flush();
  expect(game().actions).toEqual([]);
  expect(heard).toEqual([]);
});

test('without a sound theme the wall is still chosen and the pawn still steps', () => {
  const { square, tap, place, game, heard } = mount(false);
  tap(148, 200);
  place();
  fireEvent.click(square('e8'));
  flush();
  expect(game().actions).toEqual(['d4h', 'e8']);
  expect(heard).toEqual([]);
});

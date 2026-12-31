import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ClipboardProvider } from '@platform/device-client/solid';
import { Observation } from '@platform/ui-evidence-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { readBoard } from '@product/game-puzzle-client/result-board';
import { SharedPosition } from '@product/game-puzzle-client/result-link-screen';
import { ShareResult } from '@product/game-puzzle-client/share-result';
import { PlaySession } from '@product/game-ui-client/game-activity';
import {
  FinalPosition,
  ResultAction,
} from '@product/game-ui-client/game-menu-screen';
import {
  type MatchVerdict,
  Outcome,
} from '@product/game-ui-client/game-result/completion';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function mount(view: () => JSX.Element) {
  const copied: string[] = [];
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="application" viewport={{ width: 390, height: 844 }}>
        <ClipboardProvider
          value={{
            writeText: async (text) => {
              copied.push(text);
            },
          }}
        >
          {view()}
        </ClipboardProvider>
      </TaskContext>
    </ClockProvider>
  ));
  return copied;
}

function FinalBoard() {
  return (
    <>
      <FinalPosition value="c4:1:0101010" />
      <Observation testId="board">Earlier move</Observation>
    </>
  );
}

test('the result dialog shares the terminal board only for a player', async () => {
  const [verdict, setVerdict] = createSignal<MatchVerdict>('observed');
  const copies = mount(() => (
    <ResultAction value={ShareResult}>
      <PlaySession
        task="match-result"
        commands={null}
        next={null}
        outcome={
          <Outcome
            activity="match"
            title="Private opponent"
            testId="outcome"
            verdict={verdict()}
          />
        }
      >
        <FinalBoard />
      </PlaySession>
    </ResultAction>
  ));
  await screen.findByTestId('outcome');
  expect(screen.queryByTestId('share-result')).toBeNull();
  setVerdict('won');
  flush();
  fireEvent.click(await screen.findByTestId('share-result'));
  await waitFor(() => expect(copies).toHaveLength(1));
  expect(copies[0]).toEndWith('/result/4-0101010');
  expect(copies[0]).not.toContain('Private opponent');
});

test('a newcomer sees a read-only board and can start playing', async () => {
  const board = readBoard('4-0101010');
  if (!board) throw new Error('Missing position');
  const starts: string[] = [];
  mount(() => (
    <SharedPosition
      title="Four in a row"
      position={board.position}
      Board={(props) => (
        <Observation testId={props.testId}>
          {props.interactive ? 'playing' : props.position}
        </Observation>
      )}
      gameId={board.gameId}
      play={(href) => {
        starts.push(href);
      }}
    />
  ));
  expect((await screen.findByTestId('shared-final-position')).textContent).toBe(
    'c4:1:0101010'
  );
  expect(starts).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: 'Play Four in a row' }));
  expect(starts).toEqual(['/play/connect-four']);
});

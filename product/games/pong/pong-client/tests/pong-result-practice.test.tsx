import { afterEach, expect, mock, test } from 'bun:test';
import { TWO_PLAYER_SIDES } from '@platform/turn-game-shared/game-rules';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { PracticeJourney } from '@product/game-menu-client/game-menu-catalog.example';
import {
  boardArgs,
  renderGameTable,
} from '@product/game-session-client/game-frame-table.example';
import { PongBoard } from '@product/pong-client/pong-board';
import { pongGameClient } from '@product/pong-client/pong-game-client';
import { pongConfig } from '@product/pong-shared/pong-config';
import { pongPositionCodec } from '@product/pong-shared/pong-game';
import { initialPongState } from '@product/pong-shared/pong-state';
import { createPongStep } from '@product/pong-shared/pong-step';
import { configurePong } from '@product/pong-shared/pong-variant';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { Loading } from 'solid-js';
import { renderOnDevice } from './render';

afterEach(cleanup);

function ending(mode: 'serve' | 'bank' | 'spin' | 'shared'): string {
  const config = pongConfig({ targetScore: 1 });
  const step = createPongStep(config);
  const option =
    mode === 'spin'
      ? 'returns=spin'
      : mode === 'shared'
        ? 'scoring=survival'
        : 'returns=classic';
  let state = configurePong(
    initialPongState(config, () => 0),
    option
  );
  if (!state) throw new Error('Invalid Pong variant');
  const deltaMs = 1000 / config.tickRate;
  for (let tick = 1; tick <= 600; tick++) {
    state = step(
      state,
      mode === 'bank'
        ? [
            {
              playerId: 'left',
              tick,
              sequence: tick,
              value: { kind: 'target', target: 0.225 },
            },
          ]
        : [],
      { tick, deltaMs, elapsedMs: tick * deltaMs, random: () => 0.3 }
    );
    if (state.phase === 'completed') return pongPositionCodec.encode(state);
  }
  throw new Error('Pong game did not finish');
}

function mount(position: string, replay = false) {
  const finish = mock((_id: string) => undefined);
  renderOnDevice(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <PracticeJourney
        game={pongGameClient}
        progress={{ completed: () => true, finish }}
      >
        <PongBoard
          position={position}
          finalPosition={position}
          replay={replay}
          orientation="white"
          interactive={false}
          sound={false}
          syncKey={0}
          testId="pong"
          setup={null}
          hand={null}
          committed={[]}
          commitment={null}
          onAction={() => {
            throw new Error('Practice must never submit match input');
          }}
        />
      </PracticeJourney>
    </TaskContext>
  ));
  return finish;
}

test('rehearse an unreturned serve with feedback, then return to the same final score', async () => {
  const finish = mount(ending('serve'));
  const review = () =>
    screen.getByRole('button', { name: 'Practice angled returns' });
  expect(screen.getByTestId('pong-status')).toHaveTextContent(
    'Final score 0–1'
  );
  review().click();
  const court = await screen.findByTestId('practice-board');
  fireEvent.keyDown(court, { key: 'ArrowUp' });
  fireEvent.keyUp(court, { key: 'ArrowUp' });
  expect(screen.getByTestId('practice-prompt')).toHaveTextContent(
    'Aim below the ball'
  );
  expect(finish).not.toHaveBeenCalled();
  fireEvent.keyDown(court, { key: 'ArrowDown' });
  fireEvent.keyUp(court, { key: 'ArrowDown' });
  expect(finish).toHaveBeenCalledWith('read-an-angled-shot');
  screen.getByRole('button', { name: 'Back to results' }).click();
  expect(screen.getByTestId('pong-status')).toHaveTextContent(
    'Final score 0–1'
  );
  expect(document.activeElement).toBe(review());
});

test.each([
  ['bank', 'Practice bank shots', 'banking off the top wall'],
  ['spin', 'Practice spin returns', 'Sweep up through the ball'],
  ['shared', 'Practice angled returns', 'diving sharply'],
] as const)(
  'the %s game recommends a drill its court can actually play',
  (mode, label, prompt) => {
    const finish = mount(ending(mode));
    screen.getByRole('button', { name: label }).click();
    expect(screen.getByTestId('practice-prompt')).toHaveTextContent(prompt);
    screen.getByRole('button', { name: 'Back to results' }).click();
    expect(finish).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: label })).toBeVisible();
  }
);

test('no drill follows an unfinished court or covers a history replay', () => {
  mount(pongPositionCodec.encode(initialPongState(pongConfig(), () => 0)));
  expect(screen.queryByTestId('result-practice')).toBeNull();
  cleanup();
  mount(ending('serve'), true);
  expect(screen.queryByTestId('result-practice')).toBeNull();
});

test('a completed table keeps its dismissed result and returns focus to the drill', async () => {
  const args = boardArgs(ending('serve'));
  renderOnDevice(() => (
    <TaskContext scope="application" viewport={{ width: 320, height: 568 }}>
      <Loading fallback={null}>
        <PracticeJourney game={pongGameClient}>
          {renderGameTable(
            {
              gameId: pongGameClient.id,
              presentation: pongGameClient.presentation,
            },
            TWO_PLAYER_SIDES,
            args,
            {
              parameters: {
                table: {
                  turns: false,
                  ending: { winner: 'black', reason: 'score target' },
                },
              },
            }
          )}
        </PracticeJourney>
      </Loading>
    </TaskContext>
  ));
  (await screen.findByTestId('game-result-close')).click();
  const drill = await screen.findByRole('button', {
    name: 'Practice angled returns',
  });
  expect(screen.queryByTestId('game-session-board-scoreline')).toBeNull();
  expect(drill.closest('[data-board-fits="itself"]')).toContainElement(
    screen.getByTestId('game-session-board-status')
  );
  drill.click();
  (await screen.findByRole('button', { name: 'Back to results' })).click();
  const resumed = await screen.findByRole('button', {
    name: 'Practice angled returns',
  });
  expect(resumed).toBe(drill);
  expect(screen.queryByTestId('game-result-close')).toBeNull();
  expect(document.activeElement).toBe(resumed);
});

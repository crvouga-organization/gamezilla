import { afterEach, expect, mock, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { PracticeJourney } from '@product/game-menu-client/game-menu-catalog.example';
import { LightCyclesBoardView } from '@product/light-cycles-client/light-cycles-board-view';
import {
  lightCyclesDuelClient,
  lightCyclesQuadClient,
  lightCyclesTrioClient,
} from '@product/light-cycles-client/light-cycles-game-client';
import { lightCyclesLesson } from '@product/light-cycles-client/light-cycles-lesson';
import {
  type LightCyclesRiderCount,
  lightCyclesConfig,
} from '@product/light-cycles-shared/light-cycles-config';
import type { LightCyclesHeading } from '@product/light-cycles-shared/light-cycles-heading';
import {
  lightCyclesPositionCodec,
  lightCyclesStart,
} from '@product/light-cycles-shared/light-cycles-position';
import { retireLightCyclesRider } from '@product/light-cycles-shared/light-cycles-round';
import { createLightCyclesStep } from '@product/light-cycles-shared/light-cycles-step';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { renderInDevice } from './render-in-device';

afterEach(cleanup);

const modes = {
  2: lightCyclesDuelClient,
  3: lightCyclesTrioClient,
  4: lightCyclesQuadClient,
};
const config = lightCyclesConfig({ targetScore: 1 });
const step = createLightCyclesStep(config);

type Turn = readonly [
  cell: number,
  player: string,
  heading: LightCyclesHeading,
];

function finish(
  count: LightCyclesRiderCount,
  turns: readonly Turn[],
  retire = false
) {
  let state = lightCyclesStart(count, 1);
  if (retire) state = retireLightCyclesRider(state, 'white');
  const deltaMs = 1000 / config.tickRate;
  for (let tick = 1; tick <= 300; tick++) {
    const inputs = turns
      .filter(
        ([cell]) =>
          tick === config.countdownTicks + cell * config.movementTicks + 1
      )
      .map(([, playerId, heading]) => ({
        playerId,
        tick,
        sequence: tick,
        value: { round: 1, heading },
      }));
    state = step(state, inputs, {
      tick,
      deltaMs,
      elapsedMs: tick * deltaMs,
      random: () => 0,
    });
    if (state.phase === 'completed')
      return lightCyclesPositionCodec(count).encode(state);
  }
  throw new Error('The riders did not finish the scripted match');
}

function mount(count: LightCyclesRiderCount, position: string, replay = false) {
  const completed = mock((_id: string) => undefined);
  renderInDevice(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <PracticeJourney
        game={modes[count]}
        progress={{ completed: () => false, finish: completed }}
      >
        <LightCyclesBoardView
          position={position}
          orientation="white"
          replay={replay}
          interactive={false}
          sound={false}
          syncKey={0}
          testId="arena"
          setup={null}
          hand={null}
          committed={[]}
          commitment={null}
          onAction={() => {
            throw new Error('A drill cannot steer in the original game');
          }}
        />
      </PracticeJourney>
    </TaskContext>
  ));
  return completed;
}

test.each([2, 3, 4] as const)(
  '%i riders can escape the wall or an oncoming rival on either side',
  (count) => {
    const course = lightCyclesLesson(count);
    const codec = lightCyclesPositionCodec(count);
    for (const id of ['turn-at-the-wall', 'avoid-a-head-on']) {
      const drill = present(
        course.find((step) => step.id === id),
        'the collision drill'
      );
      const opening = drill.initial();
      const before = present(codec.decode(opening), 'the opening');
      const comet = present(before.riders[0], 'Comet');
      expect(comet.alive).toBe(true);
      expect(drill.play(opening, 'down', 0)).toBeNull();
      expect(drill.play(opening, 'up', 0)).toBeNull();
      expect(drill.play(opening, 'unknown', 0)).toBeNull();
      for (const heading of ['left', 'right']) {
        const next = present(drill.play(opening, heading, 0), 'a legal escape');
        const after = present(codec.decode(next), 'the escaped position');
        expect(after.riders[0]).toMatchObject({
          alive: true,
          heading,
          x: comet.x + (heading === 'left' ? -1 : 1),
        });
      }
    }
  }
);

test('a wall crash leads to a turn drill including feedback on reversal, then returns to the same result', async () => {
  const completed = mount(2, finish(2, [[0, 'white', 'up']]));
  const result = () => screen.getByTestId('arena-review');
  const before = result().textContent;
  expect(before).toContain('Comet hit a wall.');
  const drill = screen.getByRole('button', {
    name: 'Practice turning at a wall',
  });
  const reveal = mock(() => {});
  drill.scrollIntoView = reveal;
  drill.click();
  const arena = await screen.findByTestId('practice-board-arena');
  fireEvent.keyDown(arena, { key: 'ArrowDown' });
  expect(screen.getByTestId('practice-prompt')).toHaveTextContent(
    'A reversal is ignored.'
  );
  fireEvent.keyDown(arena, { key: 'ArrowUp' });
  expect(screen.getByTestId('practice-prompt')).toHaveTextContent(
    'There is no cell above Comet.'
  );
  expect(completed).not.toHaveBeenCalled();
  fireEvent.keyDown(arena, { key: 'ArrowLeft' });
  expect(completed).toHaveBeenCalledWith('turn-at-the-wall');
  reveal.mockClear();
  screen.getByRole('button', { name: 'Back to results' }).click();
  expect(result().textContent).toBe(before);
  expect(document.activeElement).toBe(screen.getByTestId('result-practice'));
  expect(reveal).toHaveBeenCalledWith({ block: 'nearest' });
});

test('two riders meeting in the same cell get the head-on drill', async () => {
  const completed = mount(
    3,
    finish(3, [
      [8, 'red', 'left'],
      [10, 'white', 'down'],
      [11, 'black', 'up'],
    ])
  );
  expect(screen.getByTestId('arena-review')).toHaveTextContent(
    'Comet tried to enter the same cell'
  );
  screen
    .getByRole('button', { name: 'Practice avoiding a head-on crash' })
    .click();
  const arena = await screen.findByTestId('practice-board-arena');
  fireEvent.keyDown(arena, { key: 'ArrowDown' });
  expect(screen.getByTestId('practice-prompt')).toHaveTextContent(
    'Both riders would enter the same cell'
  );
  screen.getByTestId('practice-board-arena-steer-0-right').click();
  expect(completed).toHaveBeenCalledWith('avoid-a-head-on');
});

test('a trail loop links to two turns, even when three riders crash in the final round', async () => {
  const completed = mount(
    4,
    finish(4, [
      [0, 'white', 'up'],
      [1, 'white', 'left'],
      [2, 'white', 'down'],
      [3, 'white', 'right'],
    ])
  );
  screen.getByRole('button', { name: 'Practice avoiding trails' }).click();
  const arena = await screen.findByTestId('practice-board-arena');
  fireEvent.keyDown(arena, { key: 'ArrowDown' });
  expect(completed).not.toHaveBeenCalled();
  fireEvent.keyDown(arena, { key: 'ArrowRight' });
  expect(completed).toHaveBeenCalledWith('chain-two-turns');
});

test('retirement and replay have no crash drill', () => {
  mount(2, finish(2, [], true));
  expect(screen.getByTestId('arena-review')).toHaveTextContent(
    'Comet retired.'
  );
  expect(screen.queryByTestId('result-practice')).toBeNull();
  cleanup();
  mount(2, finish(2, [[0, 'white', 'up']]), true);
  expect(screen.queryByTestId('result-practice')).toBeNull();
});

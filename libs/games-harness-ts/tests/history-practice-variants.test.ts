import { expect, test } from 'bun:test';
import { CONNECT_FOUR_PLAYABLE } from '@libs/connect-four-harness-ts/connect-four-playable';
import {
  type AnalysisSource,
  createAnalysisLine,
  rehearsalLine,
} from '@libs/game-session-client-ts/companion-analysis';
import { flush } from 'solid-js';
import { present } from './present-value';

const { rules } = CONNECT_FOUR_PLAYABLE.shared.turnGame;
const configuration = present(rules.configuration, 'Connect Four settings');

function checkOpening(choices: string[]) {
  const before = choices.reduce(
    (position, choice) =>
      present(configuration.apply(position, choice), choice),
    rules.initial()
  );
  const action = present(rules.legal(before).at(-1), 'rightmost drop');
  const opening = present(rules.play(before, action, '', []), 'opening move');
  const source: AnalysisSource = {
    rules,
    moves: rules.moves(opening.position, opening.history, [action]),
    viewer: null,
    suggest: () => null,
    game: {
      Board: () => null,
      canFlip: false,
      sideLabel: (side) => side,
      endingDescription: (reason) => reason,
    },
  };

  const analysis = present(
    createAnalysisLine(source, 0, () => null),
    'analysis'
  );
  expect(analysis.initialSide).toBe('white');
  expect(analysis.position()).toBe(before);
  expect(analysis.play(action)).toBe(true);
  flush();
  expect(analysis.position()).toBe(opening.position);

  const rehearsal = present(rehearsalLine(source, 0, [action]), 'rehearsal');
  expect(rehearsal.root).toBe('white');
  expect(rehearsal.recorded.before).toBe(before);
  expect(rehearsal.variation()[0]?.played).toEqual(opening);
}

for (const mode of ['classic', 'pop-out']) {
  for (const board of ['7x6', '8x7', '9x7-5']) {
    for (const series of ['series-1', 'series-2', 'series-3']) {
      test(`Connect Four ${mode} ${board} ${series} analyzes and rehearses move 1`, () => {
        checkOpening([mode, board, series]);
      });
    }
  }
}

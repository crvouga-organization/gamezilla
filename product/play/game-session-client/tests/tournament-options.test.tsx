import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import {
  boardOnly,
  fixedPlayers,
  type GameOptionGroup,
  standardSeats,
} from '@platform/turn-game-shared/game-frame';
import type { GamePresentation } from '@platform/turn-game-shared/game-presentation';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  createTournamentOptions,
  TournamentOptions,
  TournamentVariant,
} from '@product/game-session-client/tournament-options';
import type { Tournament } from '@product/game-session-shared/space-tournament';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const target: GameOptionGroup = {
  kind: 'count',
  id: 'target',
  label: () => 'Goal',
  min: 1,
  max: 99,
  default: 3,
  read: (position) => Number(position.split(':')[1]),
  encode: String,
};
const scoring: GameOptionGroup = {
  kind: 'choice',
  id: 'score',
  label: () => 'Scoring',
  default: 'regular',
  options: [
    { value: 'regular', label: () => 'Regular' },
    { value: 'bonus', label: () => 'Bonus' },
    { value: 'shared', label: () => 'Shared score' },
  ],
  read: (position) => position.split(':')[2] ?? '',
  encode: String,
};

const base: GameRules = {
  id: 'plain',
  initial: () => 'plain',
  recognizes: (fen) => fen === 'plain',
  play: () => null,
  replay: () => 'plain',
  legal: () => [],
  canWin: () => true,
  moves: () => [],
};

const race: GameRules = {
  ...base,
  id: 'race',
  initial: () => 'race:3:regular',
  recognizes: (fen) => /^race:[1-9][0-9]?:(regular|bonus|shared)$/.test(fen),
  cooperative: (fen) => scoring.read(fen) === 'shared',
  configuration: {
    restart: String,
    apply: (fen, value) => {
      if (value === 'broken') return null;
      if (value === 'bonus' && target.read(fen) === 1) return null;
      return /^\d+$/.test(value)
        ? 'race:' + value + ':' + scoring.read(fen)
        : 'race:' + target.read(fen) + ':' + value;
    },
  },
};

function presentation(
  id: string,
  options: GameOptionGroup[]
): GamePresentation<JSX.Element> {
  return {
    id,
    name: () => id,
    canFlip: false,
    Board: () => null,
    sideLabel: (side) => side,
    endingDescription: String,
    endingLabel: String,
    cues: () => [],
    frame: {
      drawOffers: false,
      players: fixedPlayers(2),
      options,
      seats: standardSeats(),
      createBoard: boardOnly(() => null),
      turnStatus: () => null,
      result: () => ({ scoreLabel: null, standings: [] }),
    },
  };
}

function mount(Child: () => JSX.Element) {
  const rules = createTurnGames(
    [base, race].map((game) => ({ rules: game, capabilities: {} }))
  );
  const presentations = [
    presentation(base.id, []),
    presentation(race.id, [target, scoring]),
  ];
  renderWithI18n(() => (
    <TaskContext>
      <TurnGamesProvider rules={rules} presentations={presentations}>
        <Child />
      </TurnGamesProvider>
    </TaskContext>
  ));
}

function picker() {
  const [game, change] = createSignal('race');
  let options: ReturnType<typeof createTournamentOptions> | undefined;
  mount(() => {
    options = createTournamentOptions(game);
    return <TournamentOptions choice={options} />;
  });
  if (!options) throw new Error('Missing rules picker');
  return { change, choice: options };
}

function click(id: string) {
  fireEvent.click(screen.getByTestId(id));
  flush();
}

test('any competitive rules and a locked default are distinct and changing games discards edits', () => {
  const { choice, change } = picker();
  expect(choice.selection()).toBeUndefined();
  click('tournament-variant-choice');
  click('tournament-rules-fixed');
  expect(choice.selection()).toEqual([]);
  click('game-session-option-score');
  click('game-session-option-score-bonus');
  click('game-session-option-target-increase');
  click('tournament-variant-choice');
  click('tournament-rules-fixed');
  expect(choice.selection()).toEqual(['bonus', '4']);
  click('tournament-variant-choice');
  click('tournament-rules-any');
  expect(choice.selection()).toBeUndefined();
  click('tournament-variant-choice');
  click('tournament-rules-fixed');
  click('game-session-option-score');
  click('game-session-option-score-bonus');
  change('plain');
  flush();
  expect(screen.queryByTestId('tournament-variant-choice')).toBeNull();
  expect(choice.selection()).toBeUndefined();
  change('race');
  flush();
  expect(choice.selection()).toBeUndefined();
  expect(screen.queryByTestId('game-session-option-score')).toBeNull();
});

test('cooperative scoring and incompatible combinations block creation until corrected', async () => {
  const { choice } = picker();
  click('tournament-variant-choice');
  click('tournament-rules-fixed');
  click('game-session-option-score');
  click('game-session-option-score-shared');
  expect(choice.selection()).toBeNull();
  expect(screen.getByTestId('tournament-rules-error')).toBeInTheDocument();
  await Promise.resolve();
  click('game-session-option-score');
  click('game-session-option-score-regular');
  expect(choice.selection()).toEqual([]);
  await choice.apply('1');
  flush();
  await choice.apply('bonus');
  flush();
  expect(choice.selection()).toBeNull();
  fireEvent.click(screen.getByText('Reset game rules'));
  flush();
  expect(choice.selection()).toEqual([]);
  expect(screen.queryByTestId('tournament-rules-error')).toBeNull();
});

test('more than 32 stepper changes keep a short command list with the final choices', async () => {
  const { choice } = picker();
  click('tournament-variant-choice');
  click('tournament-rules-fixed');
  click('game-session-option-score');
  click('game-session-option-score-bonus');
  for (let i = 4; i <= 63; i++) {
    await choice.apply(String(i));
    flush();
  }
  expect(choice.selection()).toEqual(['bonus', '63']);
  expect(choice.draft()?.position).toBe('race:63:bonus');
});

test('a locked tournament displays applied settings without controls and fails closed on invalid rules', () => {
  const entry: Tournament = {
    id: 'cup',
    game: 'race',
    seats: 2,
    players: [],
    createdAt: 1,
    first: null,
    limit: null,
  };
  const [options, setOptions] = createSignal<string[]>();
  mount(() => <TournamentVariant entry={{ ...entry, options: options() }} />);
  expect(screen.queryByTestId('tournament-variant')).toBeNull();
  setOptions([]);
  flush();
  expect(screen.getByText('Regular')).toBeInTheDocument();
  setOptions(['bonus', '21']);
  flush();
  expect(screen.getByText('Bonus')).toBeInTheDocument();
  expect(screen.getByText('21')).toBeInTheDocument();
  expect(
    screen.queryByTestId('game-session-option-target-increase')
  ).toBeNull();
  expect(screen.queryByTestId('game-session-option-score')).toBeNull();
  setOptions(['broken']);
  flush();
  expect(
    screen.getByText('These tournament rules are unavailable.')
  ).toBeInTheDocument();
});

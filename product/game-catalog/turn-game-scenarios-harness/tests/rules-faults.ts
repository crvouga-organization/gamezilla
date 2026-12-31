import type {
  DealtHandsRules,
  GameRules,
  PlayedPosition,
  PrivateSetupRules,
} from '@platform/turn-game-shared/game-rules';
import { gameSides } from '@platform/turn-game-shared/game-rules';
import { decodeConnectFour } from '@product/connect-four-shared/connect-four';
import { decodeQuoridor } from '@product/quoridor-shared/quoridor';

import { menAt } from '../src/chess-men';

export type Fault = (rules: GameRules) => GameRules;
type Correct = (played: PlayedPosition, before: string) => PlayedPosition;

function playing(change: Correct): Fault {
  return (rules) => ({
    ...rules,
    play: (position, action, history, actions) => {
      const played = rules.play(position, action, history, actions);
      return played === null ? null : change(played, position);
    },
  });
}

function refusing(
  refused: (action: string, position: string) => boolean
): Fault {
  return (rules) => ({
    ...rules,
    play: (position, action, history, actions) =>
      refused(action, position)
        ? null
        : rules.play(position, action, history, actions),
  });
}

function twice(offers: readonly string[]): readonly string[] {
  return [...offers, ...offers.slice(0, 1)];
}

function anotherThan(offers: readonly string[], chosen: string): string {
  return offers.find((offer) => offer !== chosen) ?? chosen;
}

function handing(
  rules: GameRules,
  change: (hands: DealtHandsRules) => Partial<DealtHandsRules>
): Pick<GameRules, 'hands'> {
  const { hands } = rules;
  return hands === undefined ? {} : { hands: { ...hands, ...change(hands) } };
}

function offeredTo(
  rules: GameRules,
  hands: DealtHandsRules,
  position: string,
  hidden: string
): readonly string[] {
  return gameSides(rules).flatMap((side) =>
    hands.proposals(position, hands.hand(hidden, side))
  );
}

export const OFFERS_A_MOVE_TWICE: Fault = (rules) => ({
  ...rules,
  legal: (position) => twice(rules.legal(position)),
  ...handing(rules, ({ proposals }) => ({
    proposals: (position, hand) => twice(proposals(position, hand)),
  })),
});

export const ACCEPTS_ANY_MOVE: Fault = (rules) => {
  const { play, setup } = rules;
  const legal = (position: string): string => rules.legal(position)[0] ?? '';
  return {
    ...rules,
    play: (position, action, history, actions) =>
      play(position, action, history, actions) ??
      play(position, legal(position), history, actions),
    ...(setup === undefined
      ? {}
      : {
          setup: {
            ...setup,
            resolve: (position, proposal, setups) =>
              setup.resolve(position, proposal, setups) ??
              setup.resolve(position, legal(position), setups),
          },
        }),
    ...handing(rules, (hands) => ({
      resolve: (position, proposal, hidden) => {
        const answer = hands.resolve(position, proposal, hidden);
        if ('action' in answer) return answer;
        return (
          offeredTo(rules, hands, position, hidden)
            .map((offer) => hands.resolve(position, offer, hidden))
            .find((other) => 'action' in other) ?? answer
        );
      },
    })),
  };
};

export const PLAYS_ANOTHER_MOVE: Fault = (rules) => {
  const { play, setup, hands } = rules;
  const other = (position: string, action: string): string =>
    anotherThan(rules.legal(position), action);
  if (setup !== undefined)
    return {
      ...rules,
      setup: {
        ...setup,
        resolve: (position, proposal, setups) =>
          setup.resolve(position, other(position, proposal), setups),
      },
    };
  if (hands !== undefined)
    return {
      ...rules,
      ...handing(rules, ({ resolve }) => ({
        resolve: (position, proposal, hidden) => {
          const others = offeredTo(rules, hands, position, hidden)
            .filter((offer) => offer !== proposal)
            .map((offer) => resolve(position, offer, hidden));
          return (
            others.find((answer) => 'action' in answer) ??
            resolve(position, proposal, hidden)
          );
        },
      })),
    };
  return {
    ...rules,
    play: (position, action, history, actions) =>
      play(position, other(position, action), history, actions),
  };
};

export const NEVER_ENDS: Fault = playing((played) => ({
  ...played,
  winner: null,
  reason: null,
}));

function answered<T>(ask: () => T): T | null {
  try {
    return ask();
  } catch {
    return null;
  }
}

export const READS_OVER_A_WRONG_STEP: Fault = (rules) => ({
  ...rules,
  replay: (actions, ply, current) =>
    answered(() => rules.replay(actions, ply, current)) ??
    rules.replay(
      actions.slice(0, -1),
      Math.min(ply, actions.length - 1),
      current
    ),
});

export const BELIEVES_ANY_HISTORY: Fault = (rules) => ({
  ...rules,
  moves: (position, history, actions) => {
    const moves = answered(() => rules.moves(position, history, actions)) ?? [];
    return moves.length === 0 ? rules.moves(position, '', []) : moves;
  },
  play: (position, action, history, actions) =>
    answered(() => rules.play(position, action, history, actions)) ??
    rules.play(position, action, '', []),
});

export const RECOGNIZES_ANY_POSITION: Fault = (rules) => ({
  ...rules,
  recognizes: () => true,
});

export const LETS_THE_LOSER_WIN: Fault = playing((played) => ({
  ...played,
  winner:
    played.winner === 'white'
      ? 'black'
      : played.winner === 'black'
        ? 'white'
        : played.winner,
}));

export const REFUSES_THE_WINNING_MOVE: Fault = (rules) => ({
  ...rules,
  play: (position, action, history, actions) => {
    const played = rules.play(position, action, history, actions);
    return played?.winner === null ? played : null;
  },
});

export const SHIFTS_THE_LAST_COLUMN: Fault = (rules) => ({
  ...rules,
  play: (position, action, history, actions) =>
    rules.play(position, action === '6' ? '5' : action, history, actions),
});

export const OVERLOOKS_DIAGONALS: Fault = playing((played) => {
  const { board, columns, rows } = decodeConnectFour(played.position);
  const across = Array.from({ length: rows }, (_, row) =>
    board.slice(row * columns, (row + 1) * columns)
  );
  const upwards = Array.from({ length: columns }, (_, column) =>
    across.map((cells) => cells[column] ?? 0)
  );
  const straight = [...across, ...upwards].some((cells) =>
    /1{4}|2{4}/.test(cells.join(''))
  );
  return straight || played.winner === 'draw'
    ? played
    : { ...played, winner: null, reason: null };
});

export const HIDES_THE_SIDEWAYS_JUMP: Fault = (rules) => ({
  ...rules,
  legal: (position) => {
    const { pawns, turn, size } = decodeQuoridor(position);
    const from = pawns[turn] ?? 0;
    const column = 'abcdefghi'[from % size] ?? '';
    const row = String(Math.floor(from / size) + 1);
    return rules
      .legal(position)
      .filter(
        (action) =>
          action.length !== 2 || action[0] === column || action[1] === row
      );
  },
});

export const REFUSES_WALLS_AT_THE_RIGHT_EDGE: Fault = refusing((action) =>
  /^h\d[hv]$/.test(action)
);

export const PROMOTES_ONLY_TO_A_QUEEN: Fault = (rules) => ({
  ...rules,
  legal: (position) =>
    rules.legal(position).filter((action) => !/[rbn]$/.test(action)),
});

function fenWith(position: string, field: number, value: string): string {
  return position
    .split(' ')
    .map((text, at) => (at === field ? value : text))
    .join(' ');
}

export const KEEPS_CASTLING_RIGHTS: Fault = playing((played, before) => ({
  ...played,
  position: fenWith(played.position, 2, before.split(' ')[2] ?? '-'),
}));

/** A Chess960 castle is the king's square then a square its own rook stands on. */
function castles960(position: string, action: string): boolean {
  if (!position.includes(' 960:')) return false;
  const { cells, white } = menAt(position);
  const at = (name: string) =>
    cells[name.charCodeAt(0) - 97 + (Number(name.charAt(1)) - 1) * 8];
  return (
    at(action.slice(0, 2)) === (white ? 'K' : 'k') &&
    at(action.slice(2, 4)) === (white ? 'R' : 'r')
  );
}

export const OFFERS_NO_CHESS960_CASTLES: Fault = (rules) => ({
  ...rules,
  legal: (position) =>
    rules.legal(position).filter((action) => !castles960(position, action)),
});

export const CHANGES_THE_CHESS960_START: Fault = playing((played) => ({
  ...played,
  position: played.position
    .replace(/ [A-Ha-h]+ (?=.* 960:)/, ' - ')
    .replace(/960:\d+$/, '960:7'),
}));

export const FORGETS_BLACKS_QUIET_MOVES: Fault = playing((played, before) =>
  before.split(' ')[1] === 'b' && !played.position.includes(' 0 ')
    ? {
        ...played,
        position: fenWith(played.position, 4, before.split(' ')[4] ?? '0'),
      }
    : played
);

export const CALLS_STALEMATE_A_WIN: Fault = playing((played, before) =>
  played.reason === 'stalemate'
    ? { ...played, winner: before.split(' ')[1] === 'w' ? 'white' : 'black' }
    : played
);

export const HIDES_A_SINKING: Fault = (rules) => {
  const { setup } = rules;
  return setup === undefined
    ? rules
    : {
        ...rules,
        setup: {
          ...setup,
          resolve: (position, proposal, setups) =>
            setup
              .resolve(position, proposal, setups)
              ?.replace(/:sunk:[^,*?]*/, ':hit') ?? null,
        },
      };
};

function preparing(
  change: (setup: PrivateSetupRules) => Partial<PrivateSetupRules>
): Fault {
  return (rules) => {
    const { setup } = rules;
    return setup === undefined
      ? rules
      : { ...rules, setup: { ...setup, ...change(setup) } };
  };
}

export const ACCEPTS_ANY_FLEET: Fault = preparing(({ accept }) => ({
  accept: (fleet, position) => accept(fleet, position) ?? fleet,
}));

export const CALLS_EVERY_SHOT_POSSIBLE: Fault = preparing(() => ({
  canPropose: () => true,
}));

export const BELIEVES_ANY_SINKING: Fault = (rules) => ({
  ...rules,
  play: (position, action, history, actions) =>
    rules.play(position, action, history, actions) ??
    rules.play(
      position,
      action.replace(/:sunk:[^,*?]*/, ':hit'),
      history,
      actions
    ),
});

function heartsScores(
  change: (gains: readonly number[]) => readonly number[]
): Fault {
  return playing((played, before) => {
    const scoresIn = (position: string): readonly number[] =>
      (position.split(':')[3] ?? '').split(',').map(Number);
    const old = scoresIn(before);
    const gains = scoresIn(played.position).map(
      (score, seat) => score - (old[seat] ?? 0)
    );
    if (gains.every((gain) => gain === 0)) return played;
    const scores = change(gains).map((gain, seat) => gain + (old[seat] ?? 0));
    return {
      ...played,
      position: played.position
        .split(':')
        .map((text, at) => (at === 3 ? scores.join(',') : text))
        .join(':'),
    };
  });
}

export const COUNTS_THE_QUEEN_OF_SPADES_AS_ONE: Fault = heartsScores((gains) =>
  gains.map((gain) => (gain >= 13 && gain < 26 ? gain - 12 : gain))
);

export const CHARGES_THE_MOON_SHOOTER: Fault = heartsScores((gains) =>
  gains.filter((gain) => gain === 26).length === 3
    ? gains.map((gain) => 26 - gain)
    : gains
);

export const FORGETS_THE_SEVEN_TILE_BONUS: Fault = (rules) => ({
  ...rules,
  play: (position, action, history, actions) => {
    const played = rules.play(position, action, history, actions);
    if (played === null || action.split('.').length !== 7) return played;
    const before = position.split('|')[4] ?? '';
    return {
      ...played,
      position: played.position
        .split('|')
        .map((text, at) =>
          at === 4 && text !== before
            ? text
                .split(',')
                .map((score, seat) =>
                  score === before.split(',')[seat]
                    ? score
                    : String(Number(score) - 50)
                )
                .join(',')
            : text
        )
        .join('|'),
    };
  },
});

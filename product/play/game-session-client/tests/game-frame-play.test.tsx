import { describe, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import {
  standingsByScore,
  standingsFromWinner,
} from '@platform/turn-game-shared/game-frame';
import {
  GAME_SIDES,
  type GameSide,
} from '@platform/turn-game-shared/game-rules';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  frameHeadline,
  frameHeadlineText,
  frameStandingRows,
} from '@product/game-session-client/game-frame-headline';
import { useDeviceBoardProps } from '@product/game-session-client/game-frame-play';
import {
  gameSessionDrawReason,
  gameSessionWinner,
} from '@product/game-session-client/game-frame-result';
import {
  frameTable,
  sameTable,
} from '@product/game-session-client/game-frame-table';
import { seatedPeople } from '@product/game-session-client/game-frame-watchers';
import {
  type GameSession,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { Standings } from '@product/game-ui-client/game-result/completion';
import { VisitSession } from '@product/space-ui-client/testing';

import { screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal, flush } from 'solid-js';

const NAMES: Readonly<Record<GameSide, string>> = {
  white: 'Erin',
  black: 'Sam',
  red: 'Robin',
  blue: 'Kai',
};
const nameOf = (side: GameSide): string => NAMES[side];

function themed(ui: () => JSX.Element) {
  return renderWithI18n(() => (
    <TaskContext scope="content">{ui()}</TaskContext>
  ));
}

test('handoff locks mounted boards and previously bound real-time callbacks', () => {
  const [locked, setLocked] = createSignal(false);
  const events: string[] = [];
  let board: ReturnType<typeof useDeviceBoardProps> | undefined;
  function Board() {
    board = useDeviceBoardProps({
      testId: 'game',
      position: '',
      interactive: true,
      syncKey: 0,
      orientation: 'white',
      viewer: 'white',
      seats: [],
      setup: null,
      hand: null,
      committed: [],
      commitment: null,
      onAction: (move) => events.push(move),
      simulation: {
        sides: ['white'],
        paused: false,
        stale: false,
        claim: () => events.push('claim'),
        onInput: () => events.push('input'),
        onRelease: () => {},
      },
    });
    return null;
  }
  themed(() => (
    <VisitSession access={locked() ? 'mirror' : 'active'}>
      <Board />
    </VisitSession>
  ));
  if (!board) throw new Error('Board did not mount');
  const controls = board.simulation;
  expect(board.interactive).toBe(true);
  setLocked(true);
  flush();
  expect(board.interactive).toBe(false);
  expect(board.simulation?.sides).toEqual([]);
  expect(board.simulation?.claim).toBeUndefined();
  controls?.onInput('white', {});
  controls?.claim?.();
  board.onAction('move');
  expect(events).toEqual([]);
  setLocked(false);
  flush();
  board.onAction('move');
  board.simulation?.onInput('white', {});
  expect(events).toEqual(['move', 'input']);
});

function boardOfTouchedRow(access?: 'active') {
  const [row, setRow] = createSignal({ position: 'start', chat: 0 });
  const seen: string[] = [];
  let endings = 0;
  function Listener(props: {
    readonly board: ReturnType<typeof useDeviceBoardProps>;
  }) {
    createEffect(
      () => ({ position: props.board.position, seats: props.board.seats }),
      ({ position }) => {
        seen.push(position);
        return () => {
          endings += 1;
        };
      }
    );
    return null;
  }
  function Board() {
    const board = useDeviceBoardProps({
      testId: 'game',
      get position() {
        return row().position;
      },
      interactive: true,
      syncKey: 0,
      orientation: 'white',
      viewer: 'white',
      get seats() {
        return row().position === ''
          ? []
          : GAME_SIDES.map((side) => ({ side }));
      },
      setup: null,
      hand: null,
      committed: [],
      commitment: null,
      onAction: () => {},
    });
    return <Listener board={board} />;
  }
  themed(() =>
    access ? (
      <VisitSession access={access}>
        <Board />
      </VisitSession>
    ) : (
      <Board />
    )
  );
  return { setRow, seen, endings: () => endings };
}

// regression: boards-started-over-for-every-piece-of-news
for (const access of ['active', undefined] as const)
  test(`what a board has begun goes on when its game is only written again (${access ? 'in a space' : 'alone'})`, () => {
    const board = boardOfTouchedRow(access);
    for (let chat = 1; chat <= 3; chat += 1) {
      board.setRow({ position: 'start', chat });
      flush();
    }
    expect(board.seen).toEqual(['start']);
    expect(board.endings()).toBe(0);
    board.setRow({ position: 'moved', chat: 3 });
    flush();
    expect(board.seen).toEqual(['start', 'moved']);
    expect(board.endings()).toBe(1);
  });

describe('the table around the board', () => {
  test('one other seat is a strip, two or more a rail, a solo table none', () => {
    expect(frameTable(['white', 'black'], 'white').shape).toBe('strip');
    expect(frameTable(['white', 'black', 'red'], 'white').shape).toBe('rail');
    expect(frameTable(GAME_SIDES, 'red').shape).toBe('rail');
    expect(frameTable(['white'], 'white')).toEqual({
      near: null,
      others: [],
      shape: 'none',
    });
  });

  test('the near strip is the viewer own seat, every other seat is above', () => {
    expect(frameTable(GAME_SIDES, 'red')).toEqual({
      near: 'red',
      others: ['white', 'black', 'blue'],
      shape: 'rail',
    });
    expect(frameTable(['white', 'black'], 'black').others).toEqual(['white']);
  });

  test('a table seating everyone in the same places is the same table', () => {
    expect(
      sameTable(frameTable(GAME_SIDES, 'red'), frameTable(GAME_SIDES, 'red'))
    ).toBe(true);
    expect(
      sameTable(frameTable(GAME_SIDES, 'red'), frameTable(GAME_SIDES, null))
    ).toBe(false);
  });

  test('a watcher has no own seat: the first side sits nearest', () => {
    expect(frameTable(['white', 'black'], null)).toEqual({
      near: 'white',
      others: ['black'],
      shape: 'strip',
    });
    expect(frameTable(GAME_SIDES, null).others).toEqual([
      'black',
      'red',
      'blue',
    ]);
  });
});

function activeGame(): GameSession {
  return {
    ...newGameSession({ id: 'g', creator: 'alice', position: 'position' }),
    status: 'active',
  };
}

describe('watching a game', () => {
  test('the people seated at the game never count as watching', () => {
    const game: GameSession = {
      ...activeGame(),
      black: { kind: 'person', person: 'bob' },
    };
    expect([...seatedPeople(game)].sort()).toEqual(['alice', 'bob']);
    expect(
      seatedPeople({ ...game, black: { kind: 'bot', person: '' } })
    ).toEqual(new Set(['alice']));
  });
});

const twoSeats = ['white', 'black'] as const;
const headlineText = (
  standings: Parameters<typeof frameHeadline>[0],
  viewer: GameSide | null
) => frameHeadlineText(frameHeadline(standings, viewer), nameOf, 'en');

describe('the game-over headline', () => {
  test('a seated winner reads "You won", a seated loser of two "You lost"', () => {
    const standings = standingsFromWinner('black', twoSeats);
    expect(headlineText(standings, 'black')).toBe('You won');
    expect(headlineText(standings, 'white')).toBe('You lost');
  });

  test('a watcher reads who won, by name', () => {
    expect(headlineText(standingsFromWinner('white', twoSeats), null)).toBe(
      'Erin won'
    );
    expect(
      headlineText(standingsFromWinner(['white', 'red'], GAME_SIDES), null)
    ).toBe('Erin and Robin won');
  });

  test('a draw is a draw for everyone', () => {
    const standings = standingsFromWinner('draw', twoSeats);
    expect(headlineText(standings, 'white')).toBe('The game was drawn');
    expect(headlineText(standings, null)).toBe('The game was drawn');
  });
});

describe('the game-over headline', () => {
  test('a seated player placed third at a scored table', () => {
    const scores: Readonly<Record<GameSide, number>> = {
      white: 40,
      black: 12,
      red: 30,
      blue: 55,
    };
    const standings = standingsByScore({
      winner: 'black',
      sides: GAME_SIDES,
      score: (side) => scores[side],
      best: 'lowest',
    });
    expect(headlineText(standings, 'white')).toBe('You came 3rd');
  });

  test('the result follows the stored outcome', () => {
    const over = { ...activeGame(), status: 'completed' as const };
    expect(gameSessionWinner({ ...over, outcome: 'draw' })).toBe('draw');
    expect(
      gameSessionWinner({ ...over, outcome: 'black wins by resignation' })
    ).toBe('black');
    expect(gameSessionWinner(activeGame())).toBeNull();
  });

  test('a rules draw names the rule the final position shows', () => {
    const drawn = {
      ...activeGame(),
      status: 'completed' as const,
      outcome: 'draw' as const,
    };
    const named = {
      rulesDrawDescription: (position: string) =>
        position === 'position' ? 'The board filled up.' : undefined,
    };
    expect(gameSessionDrawReason(drawn, named)).toBe('The board filled up.');
    expect(gameSessionDrawReason({ ...drawn, fen: 'other' }, named)).toBe(
      "Drawn by the game's own rules."
    );
    expect(gameSessionDrawReason(drawn)).toBe("Drawn by the game's own rules.");
    expect(
      gameSessionDrawReason({ ...drawn, outcomeReason: 'agreement' }, named)
    ).toBe('Drawn by agreement.');
    expect(gameSessionDrawReason(activeGame(), named)).toBeNull();
  });
});

describe('the standings', () => {
  test('first place first, the viewer marked, each with its score', () => {
    const scores: Readonly<Record<GameSide, number>> = {
      white: 40,
      black: 12,
      red: 30,
      blue: 55,
    };
    const rows = frameStandingRows(
      standingsByScore({
        winner: 'black',
        sides: GAME_SIDES,
        score: (side) => scores[side],
        best: 'lowest',
      }),
      'red',
      nameOf
    );
    expect(rows.map((row) => [row.name, row.place, row.score])).toEqual([
      ['Sam', 1, '12'],
      ['Robin', 2, '30'],
      ['Erin', 3, '40'],
      ['Kai', 4, '55'],
    ]);
    themed(() => <Standings scoreLabel="Score" results={rows} />);
    const items = screen.getAllByRole('listitem');
    expect(items.map((item) => item.getAttribute('data-testid'))).toEqual([
      'game-session-standing-black',
      'game-session-standing-red',
      'game-session-standing-white',
      'game-session-standing-blue',
    ]);
    expect(items[1]).toHaveAttribute('aria-current', 'true');
  });
});

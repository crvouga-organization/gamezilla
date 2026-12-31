import { expect } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  changeGameSession,
  confirmGameSessionMove,
  gameSessionMoveToConfirm,
  tapGameSessionSquares,
} from '@product/chess-root-harness/chess-game-session-board';
import {
  chessRulesNamed,
  chooseChessRules,
  historyRecordText,
  replayedPosition,
  replayFromStart,
  returnToHistory,
  startChess960AgainstBot,
} from '@product/chess-root-harness/chess960-actions';
import {
  backRow,
  castlingLine,
} from '@product/chess-root-harness/chess960-lines';
import {
  chess960Start,
  isChess960,
} from '@product/chess-rules-shared/chess960-position';
import { goBackInGame } from '@product/game-session-harness/game-navigation';
import { reviewLatestGameSession } from '@product/game-session-harness/game-session-history';
import { readGameSessionScreen } from '@product/game-session-harness/game-session-screen';
import { attemptGameSession } from '@product/game-session-harness/game-session-ui';
import { startSpace } from '@product/spaces-harness/space-actions';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { history } from './game-session-histories.steps';
import {
  customHost,
  customHumans,
  customStart,
  gameSession,
} from './game-session-world';

async function position(w: HarnessWorld, actor = customHost(w)) {
  const screen = await w.s.read(readGameSessionScreen, actor);
  return present(screen, `${actor}'s game session`).position;
}

async function agreeChess960(w: HarnessWorld, host: string, other: string) {
  await customHumans(w, { host, white: host, black: other });
  await w.s.apply(chooseChessRules, host, 'chess960');
  await customStart(w);
  w.memo.set('chess960-start', await position(w));
}

async function playToCastle(w: HarnessWorld, kingMoved: boolean) {
  const line = castlingLine(await position(w), kingMoved);
  await history(w, line.moves);
  w.memo.set('chess960-castle', line.castle);
}

Given(
  '{actor} has an active Chess960 game session with {actor}',
  agreeChess960
);
Given(
  '{actor} has an active Chess960 game session with {actor} where White can castle',
  async (w, host: string, other: string) => {
    await agreeChess960(w, host, other);
    await playToCastle(w, false);
  }
);
Given(
  "{actor} has an active Chess960 game session with {actor} where White's king has left its square and come back",
  async (w, host: string, other: string) => {
    await agreeChess960(w, host, other);
    await playToCastle(w, true);
  }
);
Given(
  '{actor} has an active Chess960 game session against a bot',
  async (w, host: string) => {
    w.memo.set('custom-host', host);
    await w.s.apply(startSpace, host);
    await w.s.apply(startChess960AgainstBot, host);
    expect((await gameSession(w)).status).toBe('active');
    w.memo.set('chess960-start', await position(w));
  }
);

When(
  '{actor} chooses Chess960 for the game session',
  async (w, actor: string) => w.s.apply(chooseChessRules, actor, 'chess960')
);
When('Alice and Bob start the game session', async (w) => customStart(w));
When(
  '{actor} tries to change the game session to standard chess',
  async (w, actor: string) =>
    w.s.apply(attemptGameSession, actor, {
      operation: 'rules',
      choice: 'standard',
    })
);
When("{actor} moves White's king onto its own rook", async (w, actor: string) =>
  w.s.apply(changeGameSession, actor, {
    operation: 'move',
    uci: String(w.memo.get('chess960-castle')),
    ply: (await gameSession(w, actor)).moves.length,
  })
);
When(
  "{actor} picks White's king and then its own rook",
  async (w, actor: string) => {
    w.memo.set('moves-before-castle', (await gameSession(w)).moves.length);
    await w.s.apply(
      tapGameSessionSquares,
      actor,
      String(w.memo.get('chess960-castle'))
    );
  }
);
When('{actor} confirms the castle', async (w, actor: string) =>
  w.s.apply(confirmGameSessionMove, actor)
);
When('{actor} moves a pawn in the game session', async (w, actor: string) =>
  w.s.apply(changeGameSession, actor, {
    operation: 'move',
    uci: 'e2e4',
    ply: 0,
  })
);
When('{actor} resigns the game session', async (w, actor: string) =>
  w.s.apply(changeGameSession, actor, { operation: 'resign' })
);

Then(
  '{actor} and {actor} see the game session is Chess960',
  async (w, first: string, second: string) => {
    for (const actor of [first, second]) {
      expect(await w.s.read(chessRulesNamed, actor)).toBe('Chess960');
      expect(isChess960(await position(w, actor))).toBe(true);
    }
  }
);
Then(
  '{actor} and {actor} see the game session is not Chess960',
  async (w, first: string, second: string) => {
    for (const actor of [first, second]) {
      expect(await w.s.read(chessRulesNamed, actor)).toBeNull();
      expect(backRow(await position(w, actor), 'white')).toBe('RNBQKBNR');
    }
  }
);
Then(
  'White and Black have the same back row, with each king between its rooks and a bishop on each square colour',
  async (w) => {
    const start = await position(w);
    const row = backRow(start, 'white');
    expect(backRow(start, 'black')).toBe(row.toLowerCase());
    expect([...row].toSorted().join('')).toBe('BBKNNQRR');
    expect(row).toMatch(/R.*K.*R/);
    expect((row.indexOf('B') + row.lastIndexOf('B')) % 2).toBe(1);
  }
);
Then(
  '{actor} can confirm the castle and it has not been sent',
  async (w, actor: string) => {
    const castle = String(w.memo.get('chess960-castle'));
    expect(await w.s.read(gameSessionMoveToConfirm, actor)).toContain(
      `${castle.slice(0, 2)} to ${castle.slice(2)}`
    );
    expect((await gameSession(w)).moves).toHaveLength(
      Number(w.memo.get('moves-before-castle'))
    );
  }
);
Then('White has castled to the usual squares', async (w) => {
  const castle = String(w.memo.get('chess960-castle'));
  const kingside = castle.slice(2) > castle.slice(0, 2);
  const row = backRow(await position(w), 'white');
  expect(kingside ? row.slice(5, 7) : row.slice(2, 4)).toBe(
    kingside ? 'RK' : 'KR'
  );
  expect((await gameSession(w)).moves.at(-1)?.san).toMatch(
    kingside ? /^O-O\+?$/ : /^O-O-O\+?$/
  );
});
Then('The bot answers with a legal Chess960 move', async (w) => {
  const start = String(w.memo.get('chess960-start'));
  for (let turn = 0; turn < 60; turn += 1) {
    if ((await gameSession(w)).moves.length === 2) break;
    await w.s.advanceTime(1_000);
  }
  const { moves, status } = await gameSession(w);
  expect(moves).toHaveLength(2);
  expect(status).toBe('active');
  expect(chess960Start(await position(w))).toBe(chess960Start(start));
});
When("{actor} returns to the game's choices", async (w, actor: string) =>
  w.s.apply(goBackInGame, actor)
);
Then(
  '{actor} plays standard chess against the bot',
  async (w, actor: string) => {
    const shown = await position(w, actor);
    expect(await w.s.read(chessRulesNamed, actor)).toBeNull();
    expect(isChess960(shown)).toBe(false);
    expect(backRow(shown, 'white')).toBe('RNBQKBNR');
  }
);
When(
  '{actor} reviews the finished game from the history',
  async (w, actor: string) => w.s.apply(reviewLatestGameSession, actor)
);
Then(
  '{actor} sees the review start from the shuffled back row',
  async (w, actor: string) => {
    await w.s.apply(replayFromStart, actor);
    expect(await w.s.read(replayedPosition, actor)).toBe(
      String(w.memo.get('chess960-start'))
    );
  }
);

function historyNames(named: boolean) {
  return async (w: HarnessWorld, actor: string) => {
    await w.s.apply(returnToHistory, actor);
    const text = await w.s.read(historyRecordText, actor);
    expect(text.includes('Chess960')).toBe(named);
  };
}

Then("{actor}'s history calls the game Chess960", historyNames(true));
Then("{actor}'s history does not call the game Chess960", historyNames(false));

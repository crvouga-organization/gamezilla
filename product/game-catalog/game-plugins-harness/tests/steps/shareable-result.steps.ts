import { expect } from 'bun:test';
import { publicBoard } from '@product/game-puzzle-client/result-board';
import { puzzleLinkPath } from '@product/game-puzzle-shared/puzzle-link';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import { sharePuzzleLink } from '@product/game-session-harness/puzzle-link';
import { solveKnownPuzzle } from '@product/game-session-harness/puzzle-moves';
import {
  readPuzzleOnBoard,
  readPuzzleState,
} from '@product/game-session-harness/puzzle-probe';
import {
  addShareSheet,
  hasOpenedApp,
  leaveUnavailableResult,
  openResultLink,
  playSharedGame,
  readAddress,
  readResultDialog,
  readSharedTexts,
  shareGameResult,
} from '@product/game-session-harness/shared-result';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { focusActor } from '@product/test-world-harness/shell-actions';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { chosen } from './game-session-set-up-world';
import { positionAfter, setupGameSession, turnGameOf } from './game-world';
import { memoString } from './memo-values';
import {
  ensureOnPuzzle,
  puzzleGameId,
  required,
  SETTLE_MS,
} from './puzzle-world';

function remembered(w: HarnessWorld, key: string): string {
  return required(memoString(w.memo.get(key)), key);
}

async function finishGame(
  w: HarnessWorld,
  actor: Actor,
  result: string
): Promise<void> {
  const opponent: Actor = 'carol';
  const moves = turnGameOf(w).fixtures.firstSideVictory;
  const played = result === 'draw' ? moves.slice(0, 2) : moves;
  await setupGameSession(w, {
    host: actor,
    first: result === 'loss' ? opponent : actor,
    second: result === 'loss' ? actor : opponent,
    moves: played,
  });
  if (result === 'draw') {
    await chosen(w, actor, { operation: 'offer' });
    await chosen(w, opponent, { operation: 'agree' });
  }
  const board = publicBoard(positionAfter(w, played, played.length));
  w.memo.set('result-path', `/result/${required(board, 'a public board')}`);
  w.memo.set('result-of', 'game');
}

async function finishPuzzle(w: HarnessWorld, actor: Actor): Promise<void> {
  await ensureOnPuzzle(w, actor);
  await w.s.apply(solveKnownPuzzle, actor, puzzleGameId(w));
  const id = required(await w.s.read(readPuzzleOnBoard, actor), 'a puzzle');
  w.memo.set('result-puzzle', id);
  w.memo.set('result-path', puzzleLinkPath(id));
  w.memo.set('result-of', 'puzzle');
}

async function share(w: HarnessWorld, actor: Actor): Promise<void> {
  await w.s.apply(focusActor, actor);
  await w.s.apply(
    remembered(w, 'result-of') === 'game' ? shareGameResult : sharePuzzleLink,
    actor
  );
}

async function onlyShare(w: HarnessWorld) {
  const shared = await w.s.read(readSharedTexts, 'alice');
  expect(shared).toHaveLength(1);
  const { text, via } = required(shared[0], 'a shared result');
  const lines = text.split('\n');
  return { via, link: required(lines.at(-1), 'a link'), lines };
}

async function expectShared(
  w: HarnessWorld,
  via: 'copy' | 'sheet',
  summary: string
): Promise<void> {
  const shared = await onlyShare(w);
  expect(shared.via).toBe(via);
  expect(shared.lines[0]?.toLowerCase()).toBe(
    `${turnGameOf(w).label} · ${summary}`.toLowerCase()
  );
  expect(shared.link).toEndWith(remembered(w, 'result-path'));
}

Given(
  "{actor}'s device {word} a share sheet",
  async (w, actor: Actor, has: string) => {
    if (has === 'has') await w.s.apply(addShareSheet, actor);
    else expect(has).toBe('lacks');
  }
);
Given(
  '{actor} finished chess with a {word}',
  async (w, actor: Actor, result: string) => finishGame(w, actor, result)
);
Given('{actor} finished a puzzle with a win', async (w, actor: Actor) =>
  finishPuzzle(w, actor)
);
Given(
  '{actor} has shared the result of a game she won',
  async (w, actor: Actor) => {
    await finishGame(w, actor, 'win');
    await share(w, actor);
  }
);
Given(
  '{actor} has shared the result of a puzzle she solved',
  async (w, actor: Actor) => {
    await finishPuzzle(w, actor);
    await share(w, actor);
  }
);
Given(
  '{actor} watched {actor} win a game',
  async (w, watcher: Actor, winner: Actor) =>
    setupGameSession(w, {
      host: winner,
      first: winner,
      second: 'carol',
      watchers: [watcher],
      moves: turnGameOf(w).fixtures.firstSideVictory,
    })
);
Given('{actor} has never used the app', async (w, actor: Actor) => {
  expect(await w.s.read(hasOpenedApp, actor)).toBe(false);
});
Given(
  'someone changed the position in the result link to invalid text',
  (w) => {
    w.memo.set('result-path', '/result/not-a-board');
  }
);

When('{actor} shares the result', share);
When('{actor} views the result', async (w, actor: Actor) => {
  await w.s.apply(focusActor, actor);
  const seen = await w.s.until((s) => gameSessionView(s, actor), {
    maxMs: SETTLE_MS,
    pred: ({ current }) => current?.status === 'completed',
  });
  expect(seen.current?.outcome).toStartWith('white wins');
  await w.s.until((s) => readResultDialog(s, actor), {
    maxMs: SETTLE_MS,
    pred: ({ shown }) => shown,
  });
});
async function openRemembered(w: HarnessWorld, actor: Actor): Promise<void> {
  await w.s.apply(openResultLink, actor, remembered(w, 'result-path'));
}

When("{actor} opens Alice's game result link", openRemembered);
When("{actor} opens Alice's puzzle result link", openRemembered);
When('{actor} opens the result link', openRemembered);

const SUMMARIES: Readonly<Record<string, string>> = {
  won: 'I won',
  lost: 'I lost',
  drew: 'Draw',
  solved: 'Puzzle solved',
};

function summaryOf(outcome: string): string {
  const summary = SUMMARIES[outcome];
  if (summary === undefined)
    throw new Error(`no share summary for the outcome ${outcome}`);
  return summary;
}

Then(
  'the share sheet contains the {string} summary and a link to the final position',
  async (w, outcome: string) => expectShared(w, 'sheet', summaryOf(outcome))
);
Then(
  'the share sheet contains the {string} summary and a link to the same puzzle',
  async (w, outcome: string) => expectShared(w, 'sheet', summaryOf(outcome))
);
Then(
  'the clipboard contains the {string} summary and a link to the final position',
  async (w, outcome: string) => expectShared(w, 'copy', summaryOf(outcome))
);
Then(
  'the clipboard contains the {string} summary and a link to the same puzzle',
  async (w, outcome: string) => expectShared(w, 'copy', summaryOf(outcome))
);
Then(
  "the message omits both players' names, account IDs, ratings and space",
  async (w) => {
    const { lines } = await onlyShare(w);
    const words = lines.slice(0, -1).join('\n');
    expect(words).not.toMatch(/alice|carol|\d|space/i);
    expect(lines).toHaveLength(3);
  }
);
Then('the link has no tracking parameters', async (w) => {
  const { link } = await onlyShare(w);
  expect(link).not.toMatch(/[?#&]/);
  expect(link).not.toContain('/space/');
});
Then("{actor} cannot share Alice's win as his own", async (w, actor: Actor) => {
  expect(await w.s.read(readResultDialog, actor)).toEqual({
    shown: true,
    offersShare: false,
  });
  await w.s.apply(focusActor, 'alice');
  await w.s.until((s) => readResultDialog(s, 'alice'), {
    maxMs: SETTLE_MS,
    pred: ({ offersShare }) => offersShare,
  });
});
Then(
  '{actor} sees the final board and can start a game of his own',
  async (w, actor: Actor) => {
    await w.s.apply(playSharedGame, actor);
    expect(await w.s.read(readAddress, actor)).toBe(
      `/play/${turnGameOf(w).shared.id}`
    );
  }
);
Then(
  "{actor} can try the same puzzle without seeing Alice's solution",
  async (w, actor: Actor) => {
    await w.s.until((s) => readPuzzleOnBoard(s, actor), {
      maxMs: SETTLE_MS,
      pred: (id) => id === remembered(w, 'result-puzzle'),
    });
    expect(await w.s.read(readPuzzleState, actor)).toBe('solving');
  }
);
Then(
  '{actor} sees that the link is unavailable and can go home',
  async (w, actor: Actor) => {
    await w.s.apply(leaveUnavailableResult, actor);
    expect(await w.s.read(readAddress, actor)).toBe('/');
  }
);

import { expect, test } from 'bun:test';
import {
  groupBoards,
  groupMatchedGame,
  move,
  resignation,
} from '@libs/game-matchmaking-harness-ts/matched-game-world';
import { multiplayerRatingAt } from '@libs/game-matchmaking-harness-ts/multiplayer-reads';
import type {
  MultiplayerGame,
  MultiplayerSide,
} from '@libs/game-matchmaking-shared-ts/game-state';
import {
  multiplayerPeople,
  multiplayerSideOf,
} from '@libs/game-matchmaking-shared-ts/multiplayer-roster';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import {
  gameHistoryReviewPosition,
  openGameHistoryRecord,
} from '@libs/game-session-harness-ts/game-history-review';
import {
  openGameChoice,
  pickGame,
} from '@libs/game-session-harness-ts/game-navigation';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { chooseGameMode } from '@libs/harness-ts/game-tiles';
import type { ProductHarness } from '@libs/harness-ts/harness';
import { actorLocalSql, signedInAccountOf } from '@libs/harness-ts/identity';
import { bringToFront } from '@libs/harness-ts/observations';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import type { HarnessWorld } from '@libs/harness-ts/spec-world';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { present } from './present-value';
import { readyPeople, timeControlFor } from './steps/matched-game';

type Seat = {
  actor: string;
  owner: string;
  side: MultiplayerSide;
  rack: string[];
};

async function deviceRack(
  s: ProductHarness,
  actor: string,
  game: MultiplayerGame
): Promise<Seat> {
  const owner = present(await signedInAccountOf(s, actor), 'signed-in account');
  const side = present(multiplayerSideOf(game, owner), 'matched side');
  const db = present(actorLocalSql(s, actor), 'device database');
  const hands = await db.query(
    sql<{
      owner_id: string;
      side: string;
      hand: string;
    }>`SELECT owner_id,side,hand FROM chess_multiplayer_hands WHERE game_id = ${game.id}`
  );
  expect(hands).toHaveLength(1);
  const hand = present(hands[0], 'private hand');
  expect(hand).toMatchObject({ owner_id: owner, side });
  const rack = hand.hand.split(',');
  expect(rack).toHaveLength(7);
  expect(game.fen).not.toContain(hand.hand);
  expect(game.pgn).not.toContain(hand.hand);
  const hidden = await db.query(
    sql<{
      id: string;
    }>`SELECT id FROM chess_multiplayer_hidden WHERE game_id = ${game.id}`
  );
  expect(hidden).toHaveLength(0);
  return { actor, owner, side, rack };
}

async function racks(
  w: HarnessWorld,
  actors: readonly string[],
  game: MultiplayerGame
) {
  const seats: Seat[] = [];
  for (const actor of actors)
    seats.push(await w.s.read(deviceRack, actor, game));
  expect(new Set(seats.flatMap((seat) => seat.rack)).size).toBe(
    actors.length * 7
  );
  expect(new Set(seats.map((seat) => seat.owner))).toEqual(
    new Set(multiplayerPeople(game))
  );
  return seats;
}

async function playRound(
  w: HarnessWorld,
  start: MultiplayerGame,
  seats: Seat[],
  { firstWord, plies }: { firstWord: string; plies: number }
) {
  const actors = seats.map((seat) => seat.actor);
  let game = start;
  for (let ply = 0; ply < plies; ply++) {
    const seat = present(
      seats.find((entry) => entry.owner === game.turn),
      'active player'
    );
    const proposal =
      ply === 0
        ? firstWord
        : ply < seats.length
          ? 'swap:' + seat.rack.slice(0, 2).join('.')
          : 'pass';
    const reply = await move(w, seat.actor, proposal);
    expect(reply.result).toMatchObject({ ok: true });
    game = await groupBoards(w, actors, (row) => row.revision === ply + 1);
    if (ply + 1 === seats.length) {
      const changed = await racks(w, actors, game);
      for (const [index, current] of changed.entries()) {
        expect(current.rack).not.toEqual(seats[index]?.rack);
      }
    }
  }
  return game;
}

async function checkRatings(
  w: HarnessWorld,
  id: string,
  seats: Seat[],
  game: MultiplayerGame
) {
  for (const seat of seats) {
    const delta = present(game[`${seat.side}_rating_diff`], 'rating change');
    if (seat.side === 'white') expect(delta).toBeGreaterThan(0);
    else expect(delta).toBeLessThan(0);
    const rating = await w.s.read(
      multiplayerRatingAt,
      seat.actor,
      id + '/',
      'blitz'
    );
    expect(rating).toMatchObject({ games: 1, rating: 1500 + delta });
  }
}

function matchWorld(s: OpenHarness, id: string, label: string): HarnessWorld {
  return {
    s,
    memo: new Map(),
    calls: [],
    ctx: {
      packageName: '@libs/games-harness-ts',
      featureUri: 'word-tiles-match',
      featureName: 'Matched Word Tiles',
      scenarioName: 'Play a rated game with private hands',
      scenarioLine: 0,
      tags: [],
      testId: id,
      variant: { id, label },
    },
  };
}

async function replayFromHistory(
  s: OpenHarness,
  actor: string,
  start: MultiplayerGame,
  end: MultiplayerGame
) {
  const ui = await s.read(actorUi, actor);
  await ui.get('game-history-record').expect.visible();
  const account = await s.read(signedInAccountOf, actor);
  const result = await ui.get('game-history-outcome').attribute('data-outcome');
  expect(result).toBe(account === end.white_id ? 'won' : 'lost');
  await s.apply(openGameHistoryRecord, actor);
  expect(await s.read(gameHistoryReviewPosition, actor)).toBe(end.fen);
  if (await ui.get('companion-review-report').isVisible())
    await ui.key('escape');
  await ui.get('game-history-review-first').tap();
  expect(await s.read(gameHistoryReviewPosition, actor)).toBe(start.fen);
}

async function openBobArchive(s: OpenHarness, id: string) {
  await s.apply(pickGame, 'bob', 'word-tiles');
  await s.apply(openGameChoice, 'bob', 'history');
  const ui = await s.read(actorUi, 'bob');
  await ui.get('game-history-empty').expect.visible();
  await ui.get('history-mode-' + id).tap();
  return ui;
}

async function review(
  s: OpenHarness,
  id: string,
  start: MultiplayerGame,
  end: MultiplayerGame
) {
  await s.read(bringToFront, 'alice');
  await s.apply(openGameHistory, 'alice');
  await replayFromHistory(s, 'alice', start, end);

  const ui = await openBobArchive(s, id);
  await replayFromHistory(s, 'bob', start, end);
  await ui.get('game-session-commands').tap();
  await ui.get('game-history-review-back-to-list').tap();
  await ui.get('game-history-record').expect.visible();
  await ui.get('history-mode-word-tiles').tap();
  await ui.get('game-history-empty').expect.visible();
  await ui.get('game-history-record').expect.hidden();
}

async function startMatch(s: OpenHarness, count: number) {
  const id = 'word-tiles-' + count;
  const game = turnConformanceGameOf({ id }, 'Word Tiles match');
  const rules = game.shared.turnGame.rules;
  await rules.prepare?.();
  const w = matchWorld(s, id, game.label);
  const actors = ['alice', 'bob', 'carol', 'dave'].slice(0, count);
  const start = await groupMatchedGame(w, {
    people: async (world, people) => {
      await readyPeople(world, people);
      await s.apply(pickGame, 'alice', id);
      await s.apply(openGameChoice, 'alice', 'multiplayer');
      const ui = await s.read(actorUi, 'alice');
      await ui.get('multiplayer-find').expect.visible();
      expect(await chooseGameMode(ui, id)).toBe(true);
    },
    participants: actors,
    timeControl: timeControlFor(w, '5+0'),
  });
  expect(start).toMatchObject({
    revision: 0,
    time_control: id + '/5+0',
    fen: rules.initial(),
  });
  const seats = await racks(w, actors, start);
  const firstWord = present(game.fixtures.firstSideVictory[0], 'opening word');
  return { w, actors, seats, start, firstWord, rules, id };
}

for (const count of [3, 4]) {
  const id = 'word-tiles-' + count;
  test(id +
    ' deals one private rack per signed-in player and shares only public moves, scores and rating changes', async () => {
    await using s = await openConformanceHarness();
    const { w, seats, start, firstWord, rules } = await startMatch(s, count);
    const end = await playRound(w, start, seats, { firstWord, plies: 7 });
    expect(end).toMatchObject({
      outcome: 'white',
      reason: 'six scoreless turns',
    });
    const actions = end.pgn.split(' ');
    expect(actions).toHaveLength(7);
    expect(actions[0]).toBe('play:f8W.g8O.h8N.i8T.j8S');
    expect(actions.slice(1, count)).toEqual(Array(count - 1).fill('swap:2'));
    expect(actions.at(-1)).toMatch(/^pass;end:\d+(,\d+)+$/);
    expect(rules.replay(actions, actions.length)).toEqual(end.fen);
    await checkRatings(w, id, seats, end);
    await review(s, id, start, end);
  }, 120_000);
}

test('word-tiles-3 reviews only public scoring plays after a resignation', async () => {
  await using s = await openConformanceHarness();
  const { w, actors, seats, start, firstWord, id } = await startMatch(s, 3);
  const played = await playRound(w, start, seats, {
    firstWord,
    plies: seats.length,
  });
  const hands = await racks(w, actors, played);
  expect((await resignation(w, 'alice')).result.ok).toBe(true);
  const end = await groupBoards(w, actors, (row) => row.outcome !== 'ongoing');
  expect(end).toMatchObject({
    outcome: 'draw',
    reason: 'participant withdrew',
    pgn: 'play:f8W.g8O.h8N.i8T.j8S swap:2 swap:2',
    fen: played.fen,
  });
  const ui = await openBobArchive(s, id);
  await s.apply(openGameHistoryRecord, 'bob');
  expect(await s.read(gameHistoryReviewPosition, 'bob')).toBe(end.fen);
  if (await ui.get('companion-review-report').isVisible())
    await ui.key('escape');
  const review = ui.get('game-history-board-review-scoring');
  await review.expect.text('Review scoring plays');
  await ui.get('game-history-board-rack').expect.hidden();
  expect(await ui.snapshotHtml()).not.toContain('Final scoring');
  await review.tap();
  const close = ui.get('game-history-board-review-close');
  await close.expect.visible();
  const doc = new DOMParser().parseFromString(
    (await ui.snapshotHtml()) ?? '',
    'text/html'
  );
  const dialog = present(
    doc
      .querySelector('[data-testid="game-history-board-review-close"]')
      ?.closest('[role="dialog"]'),
    'scoring review'
  );
  expect(dialog.textContent).toContain('Turn 1 · Amber · 36 points');
  expect(dialog.textContent).toContain(
    'WONTS across · (4 × 3 + 1 + 1 + 1 + 1 × 3) × 2 = 36'
  );
  expect(dialog.textContent).not.toMatch(/Turn [23]|Final scoring/);
  expect(dialog.textContent).toContain('Racks stay private to their players.');
  expect(dialog.querySelector('[data-testid$="-rack"]')).toBeNull();
  for (const hand of [...seats, ...hands])
    expect(dialog.outerHTML).not.toContain(hand.rack.join(','));
  await close.tap();
  await ui.get('game-history-review-back').tap();
  await ui
    .get('game-history-review-move')
    .expect.text('Move 2 of 3', { exact: false });
  await review.expect.hidden();
  await ui.get('game-history-board-rack').expect.hidden();
}, 120_000);

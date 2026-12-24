import { expect } from 'bun:test';
import {
  command,
  matchedGameOf,
  move,
  ownerOf,
  pairOf,
  viewerOf,
} from '@product/game-matchmaking-harness/matched-game-world';
import { multiplayerBoardShown } from '@product/game-matchmaking-harness/multiplayer-board';
import { gameRecordOffered } from '@product/game-matchmaking-harness/multiplayer-game-record';
import {
  returnToMultiplayerHome,
  showMultiplayerMoveList,
} from '@product/game-matchmaking-harness/multiplayer-places';
import {
  multiplayerView,
  shownMultiplayerText,
} from '@product/game-matchmaking-harness/multiplayer-reads';
import { reviewMultiplayerMoves } from '@product/game-matchmaking-harness/multiplayer-review';
import { openFindingAnOpponentIfAny } from '@product/game-matchmaking-harness/opponent-seeking';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { bringToFront } from '@product/test-world-harness/observations';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { nameEveryoneSeesOf } from '@product/profile-harness/profile-ui-reads';
import { gameOf, turnGameOf } from './game-world';
import { firstMoveOf, readyPeople, victoryMoveAt } from './matched-game';
import { deviceOffline, keepsLastKnownBoard } from './matched-game-connection';
import { pairedGame } from './paired-game';

export function openOn(w: HarnessWorld, device: string) {
  return w.s.apply(openFindingAnOpponentIfAny, device, gameOf(w).shared.id);
}

const MAX_LISTED_MOVES = 1_000;

async function shownMoveLabels(
  s: ProductHarness,
  actor: string
): Promise<readonly string[]> {
  await bringToFront(s, actor);
  const ui = await actorUi(s, actor);
  const opened = await showMultiplayerMoveList(s, actor);
  const labels: string[] = [];
  for (let ply = 1; ply <= MAX_LISTED_MOVES; ply++) {
    const move = ui.get(`multiplayer-move-${String(ply)}`);
    if (!(await move.isVisible())) break;
    labels.push(((await move.text()) ?? '').trim());
  }
  if (opened) await returnToMultiplayerHome(s, actor);
  return labels;
}

async function seesVictoryMoves(
  w: HarnessWorld,
  person: string,
  count: number
) {
  const device = viewerOf(w, person);
  const wanted = turnGameOf(w).fixtures.firstSideVictoryLabels.slice(0, count);
  await openOn(w, device);
  const shown = await w.s.until((s) => shownMoveLabels(s, device), {
    pred: (shown) => JSON.stringify(shown) === JSON.stringify(wanted),
  });
  expect(shown).toEqual(wanted);
}

async function seesWinner(w: HarnessWorld, person: string, winner: string) {
  const device = viewerOf(w, person);
  const side =
    pairedGame(w).white_id === (await ownerOf(w, winner)) ? 'white' : 'black';
  await openOn(w, device);
  await w.s.until(
    async (s) => (await multiplayerBoardShown(s, device)).outcome,
    {
      pred: (outcome) => outcome !== null && outcome !== 'ongoing',
    }
  );
  expect((await w.s.read(multiplayerBoardShown, device)).outcome).toBe(side);
}

async function recordOffered(
  w: HarnessWorld,
  person: string,
  expected: boolean
) {
  const device = viewerOf(w, person);
  await openOn(w, device);
  const wanted = { gameRecord: expected, finalPosition: expected };
  await w.s.until((s) => gameRecordOffered(s, device), {
    pred: (shown) =>
      shown.gameRecord === expected && shown.finalPosition === expected,
  });
  expect(await w.s.read(gameRecordOffered, device)).toEqual(wanted);
}

Then('{actor} sees she/he won the matched game', (w, actor: string) =>
  seesWinner(w, actor, actor)
);
Then(
  '{actor} sees {actor} won the matched game',
  (w, person: string, winner: string) => seesWinner(w, person, winner)
);
Then('{actor} sees the matched game was aborted', async (w, actor: string) => {
  const device = viewerOf(w, actor);
  await openOn(w, device);
  await w.s.until(
    async (s) => (await multiplayerBoardShown(s, device)).outcome,
    {
      pred: (outcome) => outcome === 'aborted',
    }
  );
});
Then(
  '{actor} sees her/his board and {actor} as her/his opponent',
  async (w, actor: string, opponent: string) => {
    const device = viewerOf(w, actor);
    await openOn(w, device);
    const name = String(await w.s.read(nameEveryoneSeesOf, opponent));
    await w.s.until(
      (s) => shownMultiplayerText(s, device, 'multiplayer-opponent'),
      { pred: (shown) => shown?.includes(name) === true }
    );
    expect((await w.s.read(multiplayerBoardShown, device)).gameId).toBe(
      (await w.s.read(multiplayerView, device)).game?.id ?? null
    );
  }
);
Then("{actor}'s phone keeps its last known board", (w, actor: string) =>
  keepsLastKnownBoard(w, actor)
);

Given(
  "{actor}'s phone was offline when {actor}'s first move was accepted",
  async (w, offline: string, mover: string) => {
    await deviceOffline(w, offline);
    expect((await move(w, mover, firstMoveOf(w, mover))).result.ok).toBe(true);
    await w.s.until(async (s) => (await multiplayerView(s, mover)).game, {
      pred: (game) => game?.revision === 2,
    });
  }
);

Then('{actor} sees both first moves in the move list', (w, actor: string) =>
  seesVictoryMoves(w, actor, 2)
);
Then("{actor} sees Alice's first move in the move list", (w, actor: string) =>
  seesVictoryMoves(w, actor, 1)
);
Then(
  "{actor}, {actor} and {actor} see {actor}'s first move in the move list",
  async (w, ...people: [string, string, string, string]) => {
    for (const person of people.slice(0, 3))
      await seesVictoryMoves(w, person, 1);
  }
);
Then(
  "{actor} sees both first moves and Alice's next move in the move list",
  (w, actor: string) => seesVictoryMoves(w, actor, 3)
);
Then(
  "both people see both first moves and Alice's next move in the move list",
  async (w) => {
    for (const person of pairOf(w)) await seesVictoryMoves(w, person, 3);
  }
);

When(
  '{actor} chooses the first move in the move list',
  async (w, actor: string) => {
    const device = viewerOf(w, actor);
    await openOn(w, device);
    await w.s.apply(reviewMultiplayerMoves, device, 1);
  }
);
Then(
  '{actor} is offered the game record and the final position',
  (w, actor: string) => recordOffered(w, actor, true)
);
Then(
  '{actor} is not offered the game record or the final position',
  (w, actor: string) => recordOffered(w, actor, false)
);

async function outsider(w: HarnessWorld, person: string) {
  if ((await w.s.read(multiplayerBoardShown, person)).gameId !== null) return;
  if ((await w.s.read(multiplayerView, person)).game === null)
    await readyPeople(w, [person]);
}

When(
  "{actor} opens {actor}'s matched game",
  async (w, person: string, owner: string) => {
    await matchedGameOf(w, owner);
    await outsider(w, person);
    await openOn(w, person);
  }
);
When(
  "{actor} makes a move in {actor}'s matched game",
  async (w, person: string, owner: string) => {
    const game = await matchedGameOf(w, owner);
    await outsider(w, person);
    await command(w, person, 'playMultiplayerMove', {
      gameId: game.id,
      revision: game.revision,
      uci: victoryMoveAt(w, game.revision),
    });
    await openOn(w, person);
  }
);
Then(
  '{actor} is told no matched game is available to her',
  async (w, actor: string) => {
    await w.s.until(
      (s) => shownMultiplayerText(s, actor, 'multiplayer-unavailable'),
      {
        pred: (shown) => shown !== null,
      }
    );
    expect((await w.s.read(multiplayerView, actor)).game).toBeNull();
  }
);

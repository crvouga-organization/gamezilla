import { gameSides } from '@platform/turn-game-shared/game-rules';
import { multiplayerView } from '@product/game-matchmaking-harness/multiplayer-reads';
import { requestGameOpponent } from '@product/game-matchmaking-harness/multiplayer-search-ui';
import {
  givenGameSpace,
  openFindingAnOpponent,
} from '@product/game-matchmaking-harness/opponent-seeking';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { defaultMatchChoice } from '@product/game-matchmaking-shared/match-choice';
import { multiplayerPeople } from '@product/game-matchmaking-shared/multiplayer-roster';
import type { HarnessGame } from '@product/game-session-harness/harness-game';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { playerIdOf } from '@product/test-world-harness/identity';
import { bringToFront } from '@product/test-world-harness/observations';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';

async function delivered(s: OpenHarness, actor: string) {
  const view = await s.until(
    async (world) => {
      await bringToFront(world, actor);
      const board = (await actorUi(world, actor)).get('multiplayer-game');
      const { game, search } = await multiplayerView(world, actor);
      return {
        actor,
        shown: (await board.isVisible())
          ? await board.attribute('data-game-id')
          : null,
        search,
        game,
      };
    },
    {
      pred: ({ game, search, shown }) =>
        game !== null &&
        search?.standing === 'matched' &&
        search.match_id === game.id &&
        shown === game.id,
      maxMs: 10_000,
    }
  );
  return present(view.game, actor);
}

function checkOpening(
  game: HarnessGame,
  first: MultiplayerGame,
  choice: string,
  players: readonly string[]
): void {
  if (
    first.turn !== (game.shared.turnGame === undefined ? '' : first.white_id) ||
    first.time_control !== choice ||
    first.outcome !== 'ongoing' ||
    first.revision !== 0 ||
    JSON.stringify([...multiplayerPeople(first)].sort()) !==
      JSON.stringify([...players].sort())
  )
    throw new Error(
      game.label + ' opened with the wrong players, choice or initial state'
    );
}

export async function automaticMatchMs(game: HarnessGame): Promise<number> {
  const registration = game.shared.registration;
  const choice = defaultMatchChoice(
    present(registration.capabilities.matchmaking, 'matchmaking')
  );
  const seats = gameSides(registration.rules).length;
  const people = ['alice', 'bob', 'carol', 'dave'].slice(0, seats);
  if (people.length !== seats)
    throw new Error(game.label + ' needs more test players');
  await using s = await openConformanceHarness();
  const players = [];
  for (const actor of people) {
    await s.apply(signInWithGoogle, actor);
    await s.apply(givenGameSpace, actor);
    await s.apply(openFindingAnOpponent, actor, game.shared.id);
    players.push(present(await s.read(playerIdOf, actor), actor));
  }
  if (new Set(players).size !== seats)
    throw new Error(game.label + ' needs distinct players');
  for (const actor of people.slice(0, -1)) {
    await s.apply(requestGameOpponent, actor, choice);
    const view = await s.read(multiplayerView, actor);
    if (view.game !== null || view.search?.standing !== 'waiting')
      throw new Error(game.label + ' did not wait for the final seat');
  }
  const start = await s.read((w) => w.harness.clock.now());
  await s.apply(
    requestGameOpponent,
    present(people.at(-1), 'final player'),
    choice
  );
  const first = await delivered(s, 'alice');
  checkOpening(game, first, choice, players);
  for (const actor of people.slice(1)) {
    const match = await delivered(s, actor);
    if (JSON.stringify(match) !== JSON.stringify(first))
      throw new Error(game.label + ' disagrees for ' + actor);
  }
  return (await s.read((w) => w.harness.clock.now())) - start;
}

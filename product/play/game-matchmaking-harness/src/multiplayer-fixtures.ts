import type { SqlTx } from '@platform/sql-client-shared/interface';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { OPPONENT_SEARCH_RADIUS } from '@product/game-matchmaking-search-shared/search-config';
import { findOpponentMutation } from '@product/game-matchmaking-shared/find-opponent-mutation';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import type { PlayStakes } from '@product/game-matchmaking-shared/match-choice';
import { formGameMatches } from '@product/game-matchmaking-shared/match-handoff';
import { scheduleMultiplayerDeadline } from '@product/game-matchmaking-shared/multiplayer-deadline';
import { multiplayerPeople } from '@product/game-matchmaking-shared/multiplayer-roster';
import { publishMatchGame } from '@product/game-matchmaking-shared/publish-match-game';
import { MultiplayerRatingRepository } from '@product/game-matchmaking-shared/rating-repository';
import type { MultiplayerRatingPool } from '@product/game-matchmaking-shared/time-control';
import { scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { playerIdOf } from '@product/test-world-harness/identity';
import {
  leaveMatchingToTheScenario,
  multiplayerFixture,
} from './multiplayer-fixtures-core';
import { chooseKnownSetups } from './multiplayer-setups';
import { multiplayerSpaceId } from './multiplayer-spaces';
import { holdOpponentPool } from './opponent-pool-hold';

async function holdSearch(
  s: ProductHarness,
  actor: string,
  search: {
    readonly requestId: string;
    readonly timeControl: string;
    readonly stakes?: PlayStakes | undefined;
  }
) {
  await holdOpponentPool(s);
  const spaceId = await multiplayerSpaceId(s, actor);
  return multiplayerFixture(s, actor, async (tx, env) => {
    await findOpponentMutation.run(
      { tx, env },
      { ...search, spaceId: spaceId ?? 'no-space' }
    );
    await leaveMatchingToTheScenario(tx, s.harness.clock.now());
    return [env.actorId];
  });
}

export const givenOpponentSearch = scenarioAction<
  [actor: string, timeControl: string, requestId?: string]
>({
  name: 'givenOpponentSearch',
  act: (
    s,
    actor: string,
    timeControl: string,
    requestId = s.session.ports.createId()
  ) => holdSearch(s, actor, { requestId, timeControl }),
});

export const givenSearchForStakes = scenarioAction<
  [actor: string, timeControl: string, stakes: PlayStakes | undefined]
>({
  name: 'givenSearchForStakes',
  act: (
    s,
    actor: string,
    timeControl: string,
    stakes: PlayStakes | undefined
  ) =>
    holdSearch(s, actor, {
      requestId: s.session.ports.createId(),
      timeControl,
      stakes,
    }),
});

export const pairGameOpponents = scenarioAction<
  [actor?: string, firstIsWhite?: boolean]
>({
  name: 'pairGameOpponents',
  act: async (s, actor = 'alice', firstIsWhite?: boolean) => {
    await holdOpponentPool(s);
    const formed = new Set<string>();
    await multiplayerFixture(s, actor, async (tx) => {
      const pass = await formGameMatches(
        tx,
        {
          nowMs: s.harness.clock.now(),
          createId: s.harness.server.createId,
          ...(firstIsWhite === undefined
            ? {}
            : { tieBreak: () => firstIsWhite }),
        },
        s.harness.composition.app.turnGames
      );
      for (const owner of pass) formed.add(owner);
      return pass;
    });
    await Promise.resolve(chooseKnownSetups.act(s, [...s.actors.keys()]));
  },
});

const LONGEST_RANGE_WAIT_MS =
  ((OPPONENT_SEARCH_RADIUS.maxRadius - OPPONENT_SEARCH_RADIUS.baseRadius) /
    OPPONENT_SEARCH_RADIUS.radiusGrowthPerSecond) *
    1000 +
  1000;

export const awaitGameMatch = scenarioAction<
  [first: string, second: string, firstIsWhite?: boolean]
>({
  name: 'awaitGameMatch',
  act: async (s, first: string, second: string, firstIsWhite?: boolean) => {
    await formMatchOf(s, [first, second], firstIsWhite);
    await Promise.resolve(chooseKnownSetups.act(s, [first, second]));
  },
});

export const awaitGameMatchChoosingSetups = scenarioAction<
  [first: string, second: string, firstIsWhite?: boolean]
>({
  name: 'awaitGameMatchChoosingSetups',
  act: async (s, first: string, second: string, firstIsWhite?: boolean) =>
    formMatchOf(s, [first, second], firstIsWhite),
});

async function formMatchOf(
  s: ProductHarness,
  pair: readonly string[],
  firstIsWhite?: boolean
): Promise<void> {
  const first = pair[0];
  if (first === undefined) throw new Error('A group requires participants');
  {
    const people = await Promise.all(
      pair.map((person) => playerIdOf(s, person))
    );
    for (let waited = 0; waited <= LONGEST_RANGE_WAIT_MS; waited += 1000) {
      let formed: readonly string[] = [];
      await multiplayerFixture(s, first, async (tx) => {
        formed = await formGameMatches(
          tx,
          {
            nowMs: s.harness.clock.now(),
            createId: s.harness.server.createId,
            ...(firstIsWhite === undefined
              ? {}
              : { tieBreak: () => firstIsWhite }),
          },
          s.harness.composition.app.turnGames
        );
        return formed;
      });
      if (people.every((id) => id !== null && formed.includes(id))) return;
      await s.session.advanceTime(1000);
    }
    throw new Error(`No game match formed for ${pair.join(', ')}`);
  }
}

export const awaitGameGroup = scenarioAction<[people: readonly string[]]>({
  name: 'awaitGameGroup',
  act: async (s, people) => {
    await formMatchOf(s, people);
    await Promise.resolve(chooseKnownSetups.act(s, people));
  },
});

export async function publishMultiplayerFixture(
  tx: SqlTx,
  gameId: string,
  env: MutationEnv
) {
  const game = await new MultiplayerGameRepository(tx).byId(gameId);
  if (game === null) throw new Error(`No multiplayer game ${gameId}`);
  await publishMatchGame({ tx, env }, game);
  await scheduleMultiplayerDeadline(tx, game, env.now().getTime());
  return multiplayerPeople(game);
}

export const givenMultiplayerRating = scenarioAction({
  name: 'givenMultiplayerRating',
  act: (
    s,
    actor: string,
    speed: MultiplayerRatingPool,
    rating: { readonly rating: number; readonly games: number }
  ) =>
    multiplayerFixture(s, actor, async (tx, env) => {
      await new MultiplayerRatingRepository(tx).write(
        env.actorId,
        speed,
        {
          rating: rating.rating,
          ratingDeviation: rating.games > 0 ? 80 : 350,
          volatilityMicros: 60_000,
          games: rating.games,
        },
        env.now().getTime()
      );
      return [env.actorId];
    }),
});

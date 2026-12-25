import { openGameSetupInSpace } from '@product/app-shell-harness/journey-gestures';
import {
  type MatchCheck,
  matchmakingSides,
  monitoredGames,
  verifyMatchCheck,
} from '@product/app-shell-harness/matchmaking-health';
import { tapFindOpponent } from '@product/app-shell-harness/multiplayer-journey';
import { journey, spaceRoutes } from '@product/experience-harness/catalog';
import type { Director, Plan } from '@product/walkthrough-harness/director';
import { authenticate } from './people';
import { hosting } from './variants';

async function match(d: Director, game: MatchCheck['game']) {
  await hosting(d, d.all, authenticate);
  const { id, family } = game.rules;
  await d.step(
    ['pool', 'Matchmaking', d.all],
    'Select ' + id + ' in separate spaces',
    'Every host can search with the default choice',
    () =>
      d.together(d.all, async (player) => {
        await openGameSetupInSpace(player.ui, id, 'multiplayer', family);
        await player.see('multiplayer-find');
      })
  );
  const early = d.all.slice(0, -1);
  await d.step(
    ['waiting', 'Matchmaking', early],
    'Search with one seat still empty',
    'The waiting players have no game yet',
    () =>
      d.together(early, async (player) => {
        await tapFindOpponent(player.ui);
        await player.see('multiplayer-waiting');
        await player.absent('multiplayer-game');
      })
  );
  const now = () => Promise.resolve(d.time() * 1000);
  const players: MatchCheck['players'] = [...d.all].map((actor) => ({
    now,
    act: async (_, gestures) => {
      const player = d.actor(actor);
      await player.verify(
        'Connected to the ongoing ' + id + ' board',
        async () => {
          await gestures(player.ui);
          return 'Board and own seat visible';
        }
      );
    },
  }));
  await d.step(
    ['match', 'Matchmaking', d.all],
    'Fill the last seat',
    'All players see the same match with distinct sides within five seconds',
    async () => {
      const start = await now();
      await tapFindOpponent(d.actor(d.all.slice(-1)).ui);
      await verifyMatchCheck({ game, players, start }, 5000);
    }
  );
}

export const matchmaking: Plan[] = monitoredGames.map((game) => {
  const id = 'matchmaking-' + game.rules.id;
  return {
    spec: journey({
      id,
      title: 'Find a match in ' + game.rules.id,
      description:
        'Independent hosts fill every seat and reach the same ongoing match within five seconds.',
      roles: matchmakingSides(game).map((_, i) => 'Host ' + String(i + 1)),
      features: ['games', 'matchmaking', game.rules.id],
      states: ['pool', 'waiting', 'match'],
      routes: spaceRoutes,
      sources: ['journeys/' + id],
    }),
    perform: (d) => match(d, game),
  };
});

import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { useGameSessionReview } from '@product/game-session-client/use-game-session-review';
import {
  type GameSession,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, flush } from 'solid-js';

const started: GameSession = {
  ...newGameSession({ id: 'g1', creator: 'alice', position: 'fixture:0' }),
  status: 'active',
  black: { kind: 'person', person: 'bob' },
};

export const fixtureRules: GameRules = {
  id: 'fixture',
  recognizes: (position) => position.startsWith('fixture:'),
  initial: () => 'fixture:0',
  play: () => null,
  replay: (actions, ply) =>
    'fixture:' + (actions.slice(0, ply).join('') || '0'),
  legal: () => [],
  canWin: () => true,
  moves: () => [],
};

export const turns = createTurnGames([
  { rules: fixtureRules, capabilities: {} },
]);

export function mountReview(actions: string, rules = turns) {
  const played = (moves: string): GameSession => ({
    ...started,
    fen: 'fixture:' + (moves || '0'),
    moves: [...moves].map((uci) => ({ uci, san: uci.toUpperCase() })),
  });
  const [current, setCurrent] = createSignal(played(actions));
  const mounted: ReturnType<typeof useGameSessionReview>[] = [];
  function Review(): JSX.Element {
    const games = createMemo(() => ({
      current: current(),
      history: [],
      elsewhere: null,
    }));
    mounted.push(useGameSessionReview({ current, games }));
    return null;
  }
  const view = render(() => (
    <TurnGamesProvider rules={rules} presentations={[]}>
      <Review />
    </TurnGamesProvider>
  ));
  const review = mounted[0];
  if (!review) throw new Error('Review did not mount');
  return {
    review,
    dispose: view.unmount,
    update: (moves: string) => {
      setCurrent(played(moves));
      flush();
    },
  };
}

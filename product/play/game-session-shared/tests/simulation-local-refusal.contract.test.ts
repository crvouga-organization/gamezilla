import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { GameSessionsAttr } from '@product/game-session-shared/game-session-state';
import { LocalSimulationSession } from '@product/game-session-shared/simulation-local-session';
import { continuousRaceGame } from './reference-continuous-game';
import { liveSessionRoom } from './reference-live-session-room';

// regression: simulation-local-refusal-reason
test('a refused choice in a game against bots on this device names why it was refused', async () => {
  const rig = await liveSessionRoom(true);
  const alice = await rig.connect('alice');
  const errors: unknown[] = [];
  let next = 0;
  const local = new LocalSimulationSession({
    room: alice,
    owner: 'alice',
    rules: createTurnGames([continuousRaceGame.registration]),
    ...rig,
    createId: () => `local-${++next}`,
    onError: (error) => errors.push(error),
  });
  try {
    await local.flush();
    const game = present(
      GameSessionsAttr.from(alice.state.read()).current,
      'GameSessionsAttr.from(alice.state.read()).current'
    );
    const refused = await local
      .choose({ operation: 'swap', gameId: game.id, revision: game.revision })
      .then(
        () => '',
        (error: unknown) => (error instanceof Error ? error.message : '')
      );
    expect(refused).toBe('already started');
    expect(errors).toEqual([]);
  } finally {
    local.dispose();
    rig.dispose();
  }
});

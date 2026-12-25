import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import {
  LocalSimulationRecovery,
  savedLocalSimulationRecovery,
} from '@product/game-session-shared/simulation-local-recovery';
import { LocalSimulationSession } from '@product/game-session-shared/simulation-local-session';
import { RecoverSimulation } from '@product/game-session-shared/simulation-recovery';
import { SpaceDeviceControlAttr } from '@product/spaces-shared/space-device-control';
import { continuousRaceGame } from './reference-continuous-game';
import { liveSessionRoom } from './reference-live-session-room';

test('private frames are recoverable only under the ownership token that saved them', async () => {
  const rig = await liveSessionRoom('players');
  const room = await rig.connect('alice');
  const token = present(
    SpaceDeviceControlAttr.controls.from(room.state.read())['alice']?.token,
    'controller token'
  );
  const local = new LocalSimulationSession({
    ...rig,
    room,
    owner: 'alice',
    rules: createTurnGames([continuousRaceGame.registration]),
    createId: () => 'local-input',
    onError: (error) => {
      throw error;
    },
    controlToken: token,
    ownsControl: () => true,
  });
  try {
    await local.flush();
    rig.clock.advance(50);
    await local.flush();
    const saved = present(
      await room.persistence.load(),
      'private checkpoint'
    ).payload;
    expect(LocalSimulationRecovery.is(saved)).toBe(true);
    expect(
      savedLocalSimulationRecovery(saved, 'new-controller-token')
    ).toBeNull();
    const recovered = present(
      savedLocalSimulationRecovery(saved, token),
      'owned checkpoint'
    );
    expect(RecoverSimulation.is(recovered)).toBe(true);
    expect(savedLocalSimulationRecovery(recovered, token)).toBeNull();
  } finally {
    local.dispose();
    rig.dispose();
  }
});

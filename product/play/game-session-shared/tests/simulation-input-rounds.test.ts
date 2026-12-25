import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SimulationAuthority } from '@product/game-session-shared/simulation-authority';
import { SubmitSimulationInput } from '@product/game-simulation-shared/simulation-messages';
import { raceSimulation } from './reference-simulation';

const EPOCH = 'race-rounds';
const CURRENT_ROUND = 2;

function roundRig() {
  const simulation = raceSimulation();
  const authority = new SimulationAuthority<
    ReturnType<typeof simulation.current>,
    number
  >(
    simulation,
    {
      epoch: EPOCH,
      controllers: new Map([['first', 'alice']]),
      codec: { encode: JSON.stringify, decode: () => null },
      parseInput: (value: unknown) =>
        typeof value === 'number' ? value : null,
      rounds: { current: () => CURRENT_ROUND, ofInput: (round) => round },
    },
    {
      ...createHarnessClock(),
      snapshotRate: 20,
      publish: () => {},
      measure: () => {},
      inputProcessed: () => {},
      onError: (error) => {
        throw error;
      },
    }
  );
  simulation.advanceTicks(5);
  let sequence = 0;
  const submit = (round: number, tick: number) => {
    sequence += 1;
    return authority.receive(
      {
        id: `input-${sequence}`,
        ts: 0,
        payload: SubmitSimulationInput({
          version: 1,
          epoch: EPOCH,
          playerId: 'first',
          sequence,
          tick,
          value: round,
        }),
      },
      'alice'
    );
  };
  return { authority, submit };
}

test('a control for the round a player already sees, stamped for a later tick, is kept', () => {
  const rig = roundRig();
  expect(rig.submit(CURRENT_ROUND + 1, 8)).toBeNull();
  expect(rig.submit(CURRENT_ROUND, 8)).toBeNull();
  rig.authority.dispose();
});

test('a control for a past round, a further round, or a next round not stamped ahead is refused', () => {
  const rig = roundRig();
  expect(rig.submit(CURRENT_ROUND - 1, 8)).not.toBeNull();
  expect(rig.submit(CURRENT_ROUND + 2, 8)).not.toBeNull();
  expect(rig.submit(CURRENT_ROUND + 1, 5)).not.toBeNull();
  rig.authority.dispose();
});

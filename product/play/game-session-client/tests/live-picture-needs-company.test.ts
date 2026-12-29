import { expect, test } from 'bun:test';
import {
  RequestSimulationSnapshot,
  SimulationStateChanged,
} from '@product/game-simulation-shared/simulation-messages';
import { deviceSimulation } from './reference-device-simulation';

async function run(rig: ReturnType<typeof deviceSimulation>) {
  await rig.settle();
  rig.clock.advance(50);
  await rig.settle();
  rig.clock.advance(20);
  await rig.settle();
}

test('a live game played alone sends its picture to nobody until another device looks on', async () => {
  const rig = deviceSimulation();
  const first = rig.device('first');
  const pictures = () => first.sent.filter(SimulationStateChanged.is).length;
  const playing = first.connect();
  try {
    await run(rig);
    expect(first.view().position).not.toBeNull();
    expect(pictures()).toBe(0);
    rig.device('phone');
    await run(rig);
    await run(rig);
    expect(pictures()).toBeGreaterThan(1);
    expect(rig.errors).toEqual([]);
  } finally {
    playing.dispose();
  }
});

test('a request for the picture is answered once even before the newcomer is on the list', async () => {
  const rig = deviceSimulation();
  const first = rig.device('first');
  const pictures = () => first.sent.filter(SimulationStateChanged.is).length;
  const playing = first.connect();
  try {
    await run(rig);
    expect(pictures()).toBe(0);
    rig.emit(RequestSimulationSnapshot({ version: 1 }));
    await run(rig);
    expect(pictures()).toBe(1);
    expect(rig.errors).toEqual([]);
  } finally {
    playing.dispose();
  }
});

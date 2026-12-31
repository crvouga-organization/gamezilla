import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  SimulationInputRelayed,
  SimulationStateChanged,
} from '@product/game-simulation-shared/simulation-messages';
import { SimulationReplica } from '@product/game-simulation-shared/simulation-replica';
import { letTimePass, openOnlineMatch, rejoin } from '../src/online-match';
import { LATENCIES_MS } from '../src/ordered-line';
import { REAL_TIME_GAMES } from '../src/targets';

for (const game of REAL_TIME_GAMES) {
  test(`${game.label} players and watchers predict the fixture exactly when told every input`, () => {
    const simulation = present(game.shared.registration.simulation, game.label);
    const { seed, initialPosition, inputs, expectedPosition, ticks } = present(
      game.simulationFixtures.examples.find(
        (example) => example.inputs.length > 1
      ),
      'a game with multiple controls'
    );
    const snapshot = (tick: number, state: string) =>
      SimulationStateChanged({
        version: 1,
        epoch: seed,
        revision: tick + 1,
        tick,
        state,
        paused: false,
        acknowledged:
          tick === 0
            ? {}
            : Object.fromEntries(
                inputs.map((input) => [input.playerId, input.sequence])
              ),
      });
    for (const watching of [false, true]) {
      for (const relayed of [true, false]) {
        const corrections: number[] = [];
        const device = new SimulationReplica({
          simulation,
          clock: createHarnessClock().clock,
          origin: () => ({ seed, bots: [] }),
          watching: () => watching,
          send: () => null,
          measure: (sample) => {
            if (sample.reconciled) corrections.push(sample.playbackSnaps);
          },
        });
        expect(device.receive(snapshot(0, initialPosition), seed)).toBe(true);
        for (const input of relayed ? inputs : [])
          expect(
            device.receive(
              SimulationInputRelayed({
                ...input,
                version: 1,
                epoch: seed,
                at: 0,
              }),
              seed
            )
          ).toBe(true);
        expect(device.receive(snapshot(ticks, expectedPosition), seed)).toBe(
          true
        );
        expect(corrections).toEqual([relayed ? 0 : 1]);
        expect(device.confirmedPosition()).toBe(expectedPosition);
      }
    }
  });

  test(`${game.label} advances on all screens through lag, a frozen frame and rejoining`, () => {
    const match = openOnlineMatch(
      game,
      {},
      { seed: 5, options: [], underway: false }
    );
    const ticks = () =>
      match.devices.map(({ replica }) =>
        present(replica.sampledTick(), 'a rendered frame')
      );
    const before = ticks();
    let last = before;
    const sampleEveryMs = 5;
    const watch = (ms: number) => {
      const samples = ms / sampleEveryMs;
      for (let sample = 0; sample < samples; sample++) {
        letTimePass(match, sampleEveryMs);
        const next = ticks();
        for (const [seat, tick] of next.entries())
          expect(tick).toBeGreaterThanOrEqual(
            present(last[seat], 'previous frame')
          );
        last = next;
      }
    };
    for (const [seat, device] of match.devices.entries()) {
      device.line.travel(seat, LATENCIES_MS.indexOf(400), 25);
      device.frozenUntil = match.clock.now() + 200;
    }
    watch(550);
    const returning = ticks();
    for (const device of match.devices) rejoin(match, device);
    watch(500);
    for (const device of match.devices) device.line.calm();
    watch(800);
    for (const [seat, device] of match.devices.entries()) {
      expect(returning[seat]).toBeGreaterThan(
        present(before[seat], 'before the lag')
      );
      expect(last[seat]).toBeGreaterThan(
        present(returning[seat], 'before coming back')
      );
      expect(device.replica.isStale()).toBe(false);
      expect(device.replica.confirmedPosition()).toBe(
        present(match.told.get(device.news.to), 'the server snapshot')
      );
    }
  });
}

test.each([150, 400] as const)(
  'only the sender corrects a late Pong control after %i ms of delay',
  (latencyMs) => {
    const pong = present(
      REAL_TIME_GAMES.find((game) => game.shared.id === 'pong'),
      'Pong'
    );
    const match = openOnlineMatch(
      pong,
      {},
      { seed: 5, options: [], underway: false }
    );
    const [player, ...others] = match.devices;
    const sender = present(player, 'left player');
    sender.line.travel(0, LATENCIES_MS.indexOf(latencyMs), 0);
    expect(
      sender.replica.control('white', { kind: 'direction', direction: 1 })
    ).toBe(true);
    sender.replica.release();
    letTimePass(match, 1_000);
    const sent = present(
      sender.unsettled.get(1),
      'a control that missed its tick'
    );
    if (latencyMs === 150) {
      expect(sent.to).toBeGreaterThan(sent.from);
      expect(match.engine.snapshot().acknowledged['white']).toBe(1);
    } else {
      expect(sent.to).toBe(sent.from);
      expect(match.engine.snapshot().acknowledged['white']).toBeUndefined();
    }
    expect(sender.corrections).toBeGreaterThan(0);
    for (const device of others) expect(device.corrections).toBe(0);
    expect(match.broken.has('predictions-come-true')).toBe(false);
  }
);

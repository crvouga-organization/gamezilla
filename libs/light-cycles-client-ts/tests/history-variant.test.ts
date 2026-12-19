import { expect, test } from 'bun:test';
import { lightCyclesFrame } from '@libs/light-cycles-client-ts/light-cycles-frame';
import {
  lightCyclesDuelClient,
  lightCyclesQuadClient,
  lightCyclesTrioClient,
} from '@libs/light-cycles-client-ts/light-cycles-game-client';
import { lightCyclesDuelShared } from '@libs/light-cycles-shared-ts/light-cycles-game';
import {
  lightCyclesPositionCodec,
  lightCyclesStart,
} from '@libs/light-cycles-shared-ts/light-cycles-position';

import { lightCyclesRoundStart } from '@libs/light-cycles-shared-ts/light-cycles-state';

test('every Light Cycles course choice has a distinct history group', () => {
  const rules = lightCyclesDuelShared.registration.rules;
  const setup = rules.configuration;
  const label = lightCyclesDuelClient.presentation.historyVariant;
  if (!setup || !label)
    throw new Error('Missing Light Cycles history configuration');
  const initial = rules.initial();
  const labels = new Set([label(initial)]);
  for (const group of lightCyclesFrame(2).options) {
    const choices =
      group.kind === 'count'
        ? [group.encode(9)]
        : group.options
            .filter((option) => option.value !== group.default)
            .map((option) => group.encode(option.value));
    for (const choice of choices) {
      const next = setup.apply(initial, choice);
      if (!next) throw new Error(choice);
      expect(labels.has(label(next))).toBe(false);
      expect(label(setup.restart(next))).toBe(label(next));
      labels.add(label(next));
    }
  }
});

test('rider counts stay distinct across tour rounds', () => {
  for (const [count, client] of [
    [2, lightCyclesDuelClient],
    [3, lightCyclesTrioClient],
    [4, lightCyclesQuadClient],
  ] as const) {
    const codec = lightCyclesPositionCodec(count);
    const start = {
      ...lightCyclesStart(count, 5),
      arena: 'tour',
      torus: true,
    } as const;
    const next = codec.encode({
      ...start,
      ...lightCyclesRoundStart(start.seats, start, 2),
      round: 2,
      roundWinner: 'draw',
    });
    const label = client.presentation.historyVariant;
    expect(label?.(codec.encode(start))).toBe(
      `${count} riders · First to 5 · 40×28 · Grand tour · Torus`
    );
    expect(label?.(next)).toBe(label?.(codec.encode(start)));
  }
});

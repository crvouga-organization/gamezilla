import { expect, test } from 'bun:test';
import { pongFrame } from '@libs/pong-client-ts/pong-frame';
import { pongGameClient } from '@libs/pong-client-ts/pong-game-client';
import { pongGameShared } from '@libs/pong-shared-ts/pong-game';

test('every Pong setup choice changes the history group and survives a restart', () => {
  const rules = pongGameShared.registration.rules;
  const setup = rules.configuration;
  const label = pongGameClient.presentation.historyVariant;
  if (!setup || !label) throw new Error('Missing Pong history configuration');
  const initial = rules.initial();
  const labels = new Set([label(initial)]);
  for (const group of pongFrame.options) {
    const choices =
      group.kind === 'count'
        ? [group.encode(19)]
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
  expect(labels.has('First to 19')).toBe(true);
});

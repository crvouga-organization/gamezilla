import { expect, test } from 'bun:test';
import {
  observeHeartsFirstTrick,
  passThreeHeartsCards,
} from '@libs/runtime-harness-ts/hearts-trick-journey';
import type { Driver } from '@pkgs/ui-testing-root-shared-ts/driver';
import { journeyDiagnosticDriver } from './journey-diagnostic-driver';

const HAND = '4C JC AC 2D 6D TD QD 6S JS QS 6H 9H AH'.split(' ');
const PREFIX = 'game-session-board-card-';
const PASS = 'game-session-board-pass';

function passingHand(ignoredCard?: string) {
  const base = journeyDiagnosticDriver({
    html: null,
    visible: HAND.map((card) => PREFIX + card),
    texts: {},
    captions: {},
  }).ui;
  const chosen = new Set<string>();
  const taps: string[] = [];
  let interactive = false;
  let passed = false;
  const ui: Driver = {
    ...base,
    get(id) {
      const node = base.get(id);
      const card = id.slice(PREFIX.length);
      return {
        ...node,
        attribute: (name) =>
          new Promise((resolve) => {
            resolve(name === 'aria-pressed' ? String(chosen.has(card)) : null);
          }),
        wait: (state) => {
          expect(state).toBe('enabled');
          if (id === PASS) expect(chosen.size).toBe(3);
          else if (HAND.includes(card)) interactive = true;
          else return Promise.reject(new Error('No such card'));
          return Promise.resolve();
        },
        tap: () => {
          taps.push(id);
          if (id === PASS) {
            if (chosen.size !== 3)
              return Promise.reject(new Error('Pass is disabled'));
            passed = true;
          } else if (interactive && card !== ignoredCard) {
            if (chosen.has(card)) chosen.delete(card);
            else chosen.add(card);
          }
          return Promise.resolve();
        },
        expect: {
          ...node.expect,
          hidden: () =>
            new Promise<void>((resolve) => {
              expect(id).toBe(PASS);
              expect(passed).toBe(true);

              resolve();
            }),
        },
      };
    },
  };
  return { ui, chosen, taps };
}

// regression: hearts-first-trick-pass-before-selection
test('the first trick passes the first three cards once the dealt hand takes input', async () => {
  const hand = passingHand();
  await passThreeHeartsCards(hand.ui);
  expect([...hand.chosen]).toEqual(['4C', 'JC', 'AC']);
  expect(hand.taps).toEqual([
    PREFIX + '4C',
    PREFIX + 'JC',
    PREFIX + 'AC',
    PASS,
  ]);
});

test('a delivered tap that leaves the jack unselected identifies that card before Pass', async () => {
  const hand = passingHand('JC');
  await expect(passThreeHeartsCards(hand.ui)).rejects.toThrow('JC');
  expect(hand.taps).toEqual([PREFIX + '4C', PREFIX + 'JC']);
});

test('a failed turn observation preserves the original browser failure', async () => {
  const { ui } = passingHand();
  const failure = new Error('Layout shifted');
  const result = observeHeartsFirstTrick({
    act: (_, gesture) =>
      new Promise<void>((resolve) => {
        resolve(
          gesture({
            ...ui,
            get: (id) => ({
              ...ui.get(id),
              wait: () => Promise.reject(failure),
            }),
          })
        );
      }),
  });
  await expect(result).rejects.toBe(failure);
});

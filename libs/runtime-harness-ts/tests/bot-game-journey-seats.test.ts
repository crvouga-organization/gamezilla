import { expect, test } from 'bun:test';
import { observeBotGameJourney } from '@libs/runtime-harness-ts/bot-game-journey';
import type { Driver } from '@pkgs/ui-testing-root-shared-ts/driver';
import { journeyDiagnosticDriver } from './journey-diagnostic-driver';

function seatDriver(
  base: Driver,
  visible: readonly string[],
  texts: Readonly<Record<string, string>>,
  checked: string[]
): Driver {
  return {
    ...base,
    get: (id) => ({
      ...base.get(id),
      attribute: (name) =>
        Promise.resolve(
          id === 'game-session-public' && name === 'data-status'
            ? 'active'
            : null
        ),
      layout: () => Promise.resolve({ x: 0, y: 0, width: 320, height: 320 }),
      expect: {
        visible: () =>
          new Promise<void>((resolve) => {
            expect(visible).toContain(id);
            resolve();
          }),
        hidden: () =>
          new Promise<void>((resolve) => {
            expect(visible).not.toContain(id);
            resolve();
          }),
        text: (value) =>
          new Promise<void>((resolve) => {
            expect(texts[id]).toContain(value);
            checked.push(id);
            resolve();
          }),
      },
    }),
  };
}

// regression: bot-journey-multiseat-name-wrapper
test('observes bots in the three-player Word Tiles seat wrappers', async () => {
  const texts: Readonly<Record<string, string>> = {
    'game-session-white': 'Amber RequiredHedgehog455',
    'game-session-black': 'Teal Bot (medium)',
    'game-session-red': 'Violet Bot (medium)',
  };
  const visible = [
    ...Object.keys(texts),
    'game-session-board',
    'game-session-board-rack',
    'game-session-content',
    'game-session-public',
  ];
  const base = journeyDiagnosticDriver({
    html: null,
    visible,
    texts,
    captions: {},
  }).ui;
  const checked: string[] = [];
  const ui = seatDriver(base, visible, texts, checked);
  await observeBotGameJourney(
    {
      act: (_name, gestures) =>
        new Promise<void>((resolve) => {
          resolve(gestures(ui));
        }),
    },
    'Word Tiles for three'
  );
  expect(checked).toEqual(['game-session-black', 'game-session-red']);
});

import { expect, test } from 'bun:test';
import { createPongJourneyGuide } from '@libs/runtime-harness-ts/pong-journey-court';
import type { Driver } from '@pkgs/ui-testing-root-shared-ts/driver';
import { journeyDiagnosticDriver } from './journey-diagnostic-driver';

// regression: pong-wide-journey-awaits-hidden-slider
// regression: pong-wide-court-releases-input-before-the-simulation-tick
test('wide-court arrows stay held while the paddle follows the ball, then release at its target', async () => {
  const board = 'multiplayer-board';
  const status = `${board}-status`;
  const base = journeyDiagnosticDriver({
    html: null,
    visible: [status, board],
    texts: {},
    captions: {},
  }).ui;
  const held = new Set<string>();
  const court = {
    height: 360,
    radius: 5,
    faces: { left: 30, right: 510 },
    ball: { x: 270, y: 180 },
  };
  const follow = createPongJourneyGuide(court, 'black', 'black');
  let ballX = 270;
  let ballY = 90;
  const readAttr = (id: string, name: string): string | null => {
    if (id === status && name === 'data-stage') return 'playing';
    if (id === board + '-ball') {
      return name === 'data-ball-x' ? String(ballX) : String(ballY);
    }
    if (id.endsWith('-paddle')) return name === 'y' ? '150' : '60';
    return null;
  };
  const ui: Driver = {
    ...base,
    get: (id) => ({
      ...base.get(id),
      attribute: (name) => Promise.resolve(readAttr(id, name)),
      key: (key, phase) => {
        expect(id).toBe(board);
        if (phase === 'keydown') held.add(key);
        if (phase === 'keyup') held.delete(key);
        return Promise.resolve();
      },
    }),
  };
  expect(await follow(ui)).toBe(false);
  expect([...held]).toEqual(['arrowUp']);
  ballY = 270;
  await follow(ui);
  expect([...held]).toEqual(['arrowDown']);
  ballY = 180;
  await follow(ui);
  expect(held.size).toBe(0);
  ballX = 300;
  ballY = 173;
  await follow(ui);
  expect([...held]).toEqual(['arrowUp']);
  ballY = 180;
  await createPongJourneyGuide(court, 'white', 'black')(ui);
  expect([...held]).toEqual(['arrowUp']);
});

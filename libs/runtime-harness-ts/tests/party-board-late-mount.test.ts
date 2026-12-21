import { expect, test } from 'bun:test';
import type {
  Driver,
  DriverNode,
} from '@pkgs/ui-testing-root-shared-ts/driver';
import type { PublicGameSession } from '../src/game-session-party-journey';
import { readPublicGameSession } from '../src/game-session-party-turn';
import { journeyDiagnosticDriver } from './journey-diagnostic-driver';

const SESSION: PublicGameSession = {
  position: 'quoridor:1:hill:',
  status: 'active',
  turn: 'white',
  outcome: '',
  ply: 0,
  canMove: true,
};

function lateBoard(): Driver {
  const base = journeyDiagnosticDriver({
    html: null,
    visible: [],
    texts: {},
    captions: {},
  }).ui;
  let mounted = false;
  const board: DriverNode = {
    ...base.get('game-session-public'),
    attribute: () =>
      new Promise((resolve) => {
        resolve(mounted ? JSON.stringify(SESSION) : null);
      }),
    expect: {
      ...base.get('game-session-public').expect,
      visible: () =>
        new Promise<void>((resolve) => {
          mounted = true;

          resolve();
        }),
    },
  };
  return { ...base, get: () => board };
}

// regression: party-journey-read-board-before-it-mounted
test('the party waits for its board before reading it', async () => {
  expect(await readPublicGameSession(lateBoard())).toEqual(SESSION);
});

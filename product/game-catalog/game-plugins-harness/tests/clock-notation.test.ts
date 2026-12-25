import { expect, test } from 'bun:test';
import { copiedMultiplayerText } from '@product/game-matchmaking-harness/multiplayer-game-record';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { Chess } from 'chess.js';
import { openConformanceHarness } from './conformance-world';
import { openReplay } from './open-replay';
import { present } from './present-value';
import { finishBlitz } from './timed-chess-match';

function time(ms: number) {
  const seconds = ((ms % 60_000) / 1000).toFixed(3).padStart(6, '0');
  return `0:0${Math.floor(ms / 60_000)}:${seconds}`;
}

async function copyReplay(s: OpenHarness) {
  const ui = await openReplay(s, 'alice');
  await ui.get('game-history-board').expect.visible();
  await ui.get('game-session-commands').tap();
  const copy = ui.get('game-history-copy-notation');
  await copy.tap();
  await copy.expect.text('Notation copied');
  return present(await s.read(copiedMultiplayerText, 'alice'), 'copied PGN');
}

test('Chess replay copies measured clocks after their moves and skips both grace plies', async () => {
  await using s = await openConformanceHarness({ mode: 'fast' });
  const turns = await finishBlitz(s, 'clock-notation');
  const expected = turns.slice(2).map(({ position, time: measured }) => {
    const { remaining, spent } = present(measured, 'timed move');
    return {
      fen: position,
      comment: `[%clk ${time(remaining)}] [%emt ${time(spent)}]`,
    };
  });
  const record = new Chess();
  record.loadPgn(await copyReplay(s), { strict: true });
  expect(record.getHeaders()).toMatchObject({
    Event: 'Multiplayer chess',
    TimeControl: '300+0',
    Result: '1-0',
  });
  expect(record.history()).toEqual(['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6']);
  expect(record.getComments()).toEqual(expected);
}, 120_000);

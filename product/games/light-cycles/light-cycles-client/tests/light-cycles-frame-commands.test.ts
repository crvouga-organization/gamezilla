import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { lightCyclesFrame } from '@product/light-cycles-client/light-cycles-frame';

test('Light Cycles offers no draw by agreement at any table size', () => {
  for (const riders of [2, 3, 4] as const)
    expect(lightCyclesFrame(riders).drawOffers).toBe(false);
});

const RAIL = join(
  import.meta.dir,
  '../../../../play/game-ui-client/src/game-player-rail/game-player-rail.module.css'
);

// regression: light-cycles-tiles-grow-when-the-arena-arrives
test('the player tiles have their height before the arena is loaded', () => {
  for (const riders of [2, 3, 4] as const)
    expect(lightCyclesFrame(riders).playfield).toBe('arena');
  const sheet = readFileSync(RAIL, 'utf8').replaceAll(/\s+/g, ' ');
  const roomyTiles =
    /\[data-game-board-stage\]:is\( ?\[data-playfield="arena"\], :has\(\[data-component="TrailArena"\]\) ?\) \.playerRail\[data-seats-3plus="true"\] \.chipFrame \{ & \.chipNameLine \{ min-height: var\(--ui-space-6\); \}/;
  expect(sheet).toMatch(roomyTiles);
});

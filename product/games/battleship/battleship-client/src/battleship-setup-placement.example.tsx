import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import type { Kv } from '@platform/kv-shared/interface';
import type { GameSetups } from '@platform/turn-game-shared/game-rules';
import { encodeBattleshipPosition } from '@product/battleship-shared/battleship-position';
import {
  battleshipRules,
  resolveBattleshipShot,
} from '@product/battleship-shared/battleship-rules';
import { expect } from 'storybook/test';

export function fleetDevice(beforeSave: () => Promise<void>): Kv {
  const memory = new KvImplInMemory();
  const kv: Kv = {
    get: (key) => memory.get(key),
    put: async (key, record) => {
      if (key === 'ui.prefs/battleship-formation') await beforeSave();
      await memory.put(key, record);
    },
    zap: (key) => memory.zap(key),
    tx: (run) => run(kv),
  };
  return kv;
}

export async function checkSetupScreenOnPhone(
  root: HTMLElement
): Promise<void> {
  const find = (selector: string) => {
    const element = root.querySelector<HTMLElement>(selector);
    if (!element) throw new Error(`Missing ${selector}`);
    return element;
  };
  const at = (id: string) => find(`[data-testid="game-session-${id}"]`);
  await expect(
    root.querySelector('[data-testid="game-session-create"]')
  ).toBeNull();
  await expect(at('setup-choose')).toBeEnabled();
  for (const id of ['setup-random', 'setup-choose']) {
    const label = at(id).firstElementChild;
    if (!label) throw new Error(`Missing the label of ${id}`);
    await expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
  }

  const grid = at('setup-grid').getBoundingClientRect();
  await expect(grid.width).toBeGreaterThan(0);
  await expect(grid.top).toBeGreaterThanOrEqual(0);
  const ready = at('setup-choose').getBoundingClientRect();
  const sideways = window.innerWidth >= 550 && window.innerHeight < 440;
  if (sideways) await expect(grid.right).toBeLessThanOrEqual(ready.left + 1);
  const floor = sideways ? window.innerHeight : ready.top;
  await expect(grid.bottom).toBeLessThanOrEqual(floor + 1);
  await expect(ready.bottom).toBeLessThanOrEqual(window.innerHeight + 1);
}

export const BLUE_FLEET =
  'fleet:carrier@a1h;battleship@a3h;cruiser@a5h;submarine@a7h;destroyer@a9h';
export const RED_FLEET =
  'fleet:carrier@f2h;battleship@f4h;cruiser@f6h;submarine@f8h;destroyer@f10h';
export const FLEETS: GameSetups = { white: BLUE_FLEET, black: RED_FLEET };

export function after(cells: readonly string[]): string {
  const actions: string[] = [];
  for (const cell of cells) {
    const action = resolveBattleshipShot(
      encodeBattleshipPosition(actions),
      cell,
      FLEETS,
      'reveal-on-victory'
    );
    if (action === null) throw new Error(`Refused shot at ${cell}`);
    actions.push(action);
  }
  return encodeBattleshipPosition(actions);
}

export function recorded(position: string): readonly string[] {
  return battleshipRules.moves(position, '', []).map((move) => move.label);
}

export const VOLLEYS = ['f10', 'a2', 'g10', 'b9', 'f2', 'a1', 'g2', 'c4'];
const RED_CELLS = 'f2 g2 h2 i2 j2 f4 g4 h4 i4 f6 g6 h6 f8 g8 h8 f10 g10'.split(
  ' '
);
const RED_MISSES = 'a2 b2 c2 d2 e2 f2 g2 h2 i2 j2 a4 b4 c4 d4 e4 f4'.split(' ');
export const BLUE_VICTORY = RED_CELLS.flatMap((cell, i) => {
  const reply = RED_MISSES[i];
  return reply === undefined ? [cell] : [cell, reply];
});

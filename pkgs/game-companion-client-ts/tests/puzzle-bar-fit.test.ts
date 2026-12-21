import { describe, expect, test } from 'bun:test';
import {
  type BarCommandId,
  fitBarCommands,
  rowSlotsAlone,
  rowSlotsBesidePrimary,
} from '../src/companion-policy';

const ROWS: Readonly<Record<string, readonly BarCommandId[]>> = {
  solving: ['hint', 'skip', 'start', 'back', 'forward', 'end', 'share'],
  lookingBack: [
    'hint',
    'skip',
    'start',
    'back',
    'forward',
    'end',
    'latest',
    'share',
  ],
  wrong: ['solution', 'skip', 'start', 'back', 'forward', 'end', 'share'],
  result: ['retry', 'start', 'back', 'forward', 'end', 'share'],
};

const WIDTHS = Array.from({ length: 61 }, (_, i) => 280 + i * 10);

function together(
  ids: readonly BarCommandId[],
  a: BarCommandId,
  b: BarCommandId
) {
  return ids.includes(a) === ids.includes(b);
}

describe('fitBarCommands', () => {
  // regression: puzzle-action-bar-scrolls-sideways-on-a-phone
  test.each(Object.entries(ROWS))(
    'the %s row never needs more buttons than fit, at any width',
    (_state, ids) => {
      for (const width of WIDTHS)
        for (const slots of [
          rowSlotsAlone(width),
          rowSlotsBesidePrimary(width),
        ]) {
          const fit = fitBarCommands(ids, slots);
          const drawn = fit.direct.length + (fit.more.length > 0 ? 1 : 0);
          expect(drawn).toBeLessThanOrEqual(slots);
          expect([...fit.direct, ...fit.more].sort()).toEqual([...ids].sort());
          expect(together(fit.direct, 'back', 'forward')).toBe(true);
          expect(together(fit.direct, 'start', 'end')).toBe(true);
        }
    }
  );

  test('the plan actions and Skip stay on the row; Share is the first to go', () => {
    const fit = fitBarCommands(ROWS['wrong'] ?? [], rowSlotsBesidePrimary(390));
    expect(fit.direct).toEqual(['solution', 'skip']);
    expect(fit.more).toContain('share');
    const solving = fitBarCommands(ROWS['solving'] ?? [], rowSlotsAlone(390));
    expect(solving.direct).toEqual(['hint', 'skip', 'back', 'forward']);
    expect(solving.more).toEqual(['start', 'end', 'share']);
  });

  test('a row that fits keeps every command and needs no menu', () => {
    const fit = fitBarCommands(ROWS['solving'] ?? [], rowSlotsAlone(1024));
    expect(fit.more).toEqual([]);
  });

  test('the slot count follows the command row the bar draws', () => {
    expect(rowSlotsAlone(390)).toBe(6);
    expect(rowSlotsBesidePrimary(390)).toBe(4);
    expect(rowSlotsBesidePrimary(360)).toBe(3);
    expect(rowSlotsAlone(0)).toBe(Number.POSITIVE_INFINITY);
  });
});

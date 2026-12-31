import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { heartsFrame } from '@product/hearts-client/hearts-frame';

const HEARTS = join(import.meta.dir, '../..');
const STYLES = join(HEARTS, 'hearts-board-client/src');

// regression: hearts-table-narrowed-to-a-square-board
test('the table lays itself out, so the stage never narrows it to a square board', () => {
  expect(heartsFrame.playfield).toBe('card-table');
});

// regression: hearts-phone-spacing-arrives-with-the-table
test('the room around the table loads with the frame, so nothing moves when the table itself arrives', () => {
  const imports = (path: string) =>
    [
      ...readFileSync(join(HEARTS, path), 'utf8').matchAll(
        /^import .*'(?:\.|@product\/hearts-board-client)\/(.+)';$/gm
      ),
    ].map((found) => found[1]);
  expect(imports('hearts-client/src/hearts-frame.tsx')).toContain('playfield');
  const early = imports('hearts-board-client/src/playfield.ts');
  const awaiting = readdirSync(STYLES).filter(
    (file) =>
      file.endsWith('.css') &&
      readFileSync(join(STYLES, file), 'utf8').includes(
        '[data-playfield="card-table"]'
      )
  );
  expect(awaiting.length).toBeGreaterThan(0);
  expect(early).toEqual(awaiting);
});

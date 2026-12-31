import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const BOARD = join(import.meta.dir, '../../quoridor-board-client/src');
const FRAME = join(import.meta.dir, '../src/quoridor-frame.tsx');
const read = (file: string) => readFileSync(join(BOARD, file), 'utf8');

// regression: quoridor-phone-spacing-arrives-with-the-board
test('the room around the board loads with the frame, so nothing moves when the board itself arrives', () => {
  const awaiting = readdirSync(BOARD).filter(
    (file) =>
      file.endsWith('.css') &&
      read(file).includes('[data-playfield="board-and-reserves"]')
  );
  expect(awaiting.length).toBeGreaterThan(0);
  const early = [
    ...read('square-policy.tsx').matchAll(/^import '\.\/(.+\.css)';$/gm),
  ].map((found) => found[1]);
  expect(early).toEqual(awaiting);
  expect(read('square-policy.tsx')).toContain(
    'export function quoridorPlayerName('
  );
  expect(readFileSync(FRAME, 'utf8')).toContain('quoridorPlayerName(');
});

import { expect, test } from 'bun:test';
import { join } from 'node:path';

test('the side rail never lets its tools row shrink below the buttons it holds', async () => {
  const css = await Bun.file(
    join(import.meta.dir, '..', 'src/game-session-layout/side-rail.module.css')
  ).text();
  const rows =
    /grid-template-rows:\s*var\(--game-side-head, 0px\)([^;]*);/.exec(css);
  expect(rows?.[1]?.replace(/\s+/g, ' ').trim()).toEndWith(
    'minmax(var(--game-information-room, 3rem), 1fr) minmax( min-content, auto ) auto'
  );
});

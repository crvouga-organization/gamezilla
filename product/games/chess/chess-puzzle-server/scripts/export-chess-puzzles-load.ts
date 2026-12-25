// @io-wall-ok process

import { assert } from '@platform/assert-shared/singleton';
import { exportChessPuzzlesLoadFile } from '@product/chess-puzzle-server/export-chess-puzzles-load';

await exportChessPuzzlesLoadFile(process.argv.slice(2)).catch(
  (error: unknown) => {
    assert.fail('export:puzzles-load failed', { error });
  }
);

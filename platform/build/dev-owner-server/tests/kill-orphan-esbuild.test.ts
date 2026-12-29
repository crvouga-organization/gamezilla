import { expect, test } from 'bun:test';
import { join } from 'node:path';
import {
  killAllEsbuildServices,
  killOrphanEsbuildServices,
} from '@platform/dev-owner-server/kill-orphan-esbuild';

function cleanupWithoutPs(platform: NodeJS.Platform): void {
  const options = { commandIncludes: import.meta.dir, platform };
  const path = process.env['PATH'];
  process.env['PATH'] = join(import.meta.dir, 'no-such-bin');
  try {
    killOrphanEsbuildServices(options);
    killAllEsbuildServices(options);
  } finally {
    process.env['PATH'] = path;
  }
}

test('esbuild cleanup is a no-op on Windows, where there is no ps to snapshot', () => {
  // regression: windows-ci-esbuild-cleanup-ps
  expect(() => cleanupWithoutPs('win32')).not.toThrow();
  expect(() => cleanupWithoutPs('linux')).toThrow(
    'Ownership process snapshot failed'
  );
});

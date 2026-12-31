import { expect, test } from 'bun:test';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import type { Gh } from '@platform/sql-cli-prod-shared/client';
import { artifactDownloader } from '../src/artifact-io';
import { openReadOnlySession } from '../src/postgres-session';
import { writeSealedResult } from '../src/result-file-io';

test('a missing database configuration fails before opening a session', async () => {
  await expect(openReadOnlySession('')).rejects.toThrow(
    'OBS_READONLY_DATABASE_URL is unset'
  );
});

for (const outcome of [
  'valid',
  'extra file',
  'network failure',
  'empty',
] as const) {
  test(
    'only the sealed SQL result is returned and scratch files are removed for ' +
      outcome,
    async () => {
      const root = mkdtempSync(join(tmpdir(), 'result-fixture-'));
      const name = 'prod-sql-42';
      const dir = join(root, name);
      const commands: (readonly string[])[] = [];
      const gh: Gh = async (args) => {
        commands.push(args);
        if (args[0] === 'run') {
          if (outcome === 'network failure') throw new Error('offline');
          if (outcome !== 'empty') await writeSealedResult(dir, 'sealed');
          if (outcome === 'extra file')
            writeFileSync(join(dir, 'other.txt'), 'other');
          return '';
        }
        return '123';
      };
      try {
        const result = artifactDownloader(gh, root)(
          'owner/project',
          '17',
          name
        );
        if (outcome === 'valid') expect(await result).toBe('sealed');
        else if (outcome === 'network failure')
          await expect(result).rejects.toThrow('offline');
        else await expect(result).rejects.toThrow(/result/);
        expect(commands[0]).toEqual([
          'run',
          'download',
          '17',
          '--repo',
          'owner/project',
          '--name',
          name,
          '--dir',
          dir,
        ]);
        expect(commands.at(-1)).toEqual([
          'api',
          '-X',
          'DELETE',
          'repos/owner/project/actions/artifacts/123',
        ]);
        expect(existsSync(dir)).toBe(false);
      } finally {
        removeTree(root, { whenLocked: 'leave' });
      }
    }
  );
}

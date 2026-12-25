// @io-wall-ok process platform
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import {
  CHROME_FOR_TESTING_TOOL,
  chromeArchivePath,
} from '@platform/ui-testing-bun-webview-shared/chrome-for-testing';

export function resolveChromeBinary(overridePath?: string): string | undefined {
  if (overridePath) return overridePath;
  const selected = spawnSync('mise', ['where', CHROME_FOR_TESTING_TOOL], {
    encoding: 'utf8',
  });
  const directory = selected.stdout?.trim();
  if (selected.status !== 0 || !directory) return undefined;
  return resolve(directory, chromeArchivePath(process.platform));
}

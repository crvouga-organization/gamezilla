// @io-wall-ok process platform environment
import { spawnSync } from 'node:child_process';
import { isAbsolute } from 'node:path';
import {
  CHROME_FOR_TESTING_TOOL,
  chromeForTestingBinary,
} from '@platform/ui-testing-bun-webview-server/chrome-for-testing';

function storybookRenderer(): string {
  if (process.platform === 'linux' && process.arch === 'arm64') {
    const path = process.env['BUN_CHROME_PATH'];
    if (path && isAbsolute(path)) return path;
    throw new Error(
      'Set BUN_CHROME_PATH to an absolute Chromium path on Linux ARM64'
    );
  }
  const chromeDirectory = spawnSync(
    'mise',
    ['where', CHROME_FOR_TESTING_TOOL],
    {
      encoding: 'utf8',
    }
  );
  if (chromeDirectory.status !== 0)
    throw new Error(
      'Install the pinned renderer with mise install http:chrome-for-testing'
    );
  return chromeForTestingBinary(chromeDirectory.stdout.trim());
}

export const executablePath = storybookRenderer();

// @io-wall-ok filesystem process platform
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { capture } from '@platform/os-server/command';
import { isRecord } from './json-narrow';
import { writeHostKey } from './package-hosts';
import { workspace } from './workspace-tools';
import { writeGenerated } from './write-generated';

export const PLATFORM_KEY_FILE =
  'platform/build/workspace-cli-harness/turbo-platform-key.json';

const REPO_ROOT = join(import.meta.dirname, '../../../..');

type PlatformKeyMode = 'runtime' | 'pr' | 'verify-plan';

export function writePlatformCacheKey(
  root = REPO_ROOT,
  mode: PlatformKeyMode = 'runtime'
): void {
  writeHostKey(root);
  const key = {
    platform: process.platform,
    arch: process.arch,
    bun: Bun.version,
    chrome:
      mode === 'runtime'
        ? visualBrowserVersion(root)
        : chromeVersionFromManifest(
            readFileSync(join(root, 'mise.toml'), 'utf8')
          ),
  };
  writeGenerated(
    join(root, PLATFORM_KEY_FILE),
    `${JSON.stringify(key, null, 2)}\n`
  );
  if (mode !== 'pr') {
    const result = capture(
      process.execPath,
      [workspace.cacheInputs, '--root', root],
      { cwd: REPO_ROOT }
    );
    if (result.status !== 0)
      throw new Error(`Cannot prepare cache inputs: ${result.stderr}`);
  }
}

export function chromeVersionFromManifest(tomlText: string): string | null {
  const parsed: unknown = Bun.TOML.parse(tomlText);
  if (!isRecord(parsed) || !isRecord(parsed['tools'])) return null;
  const chrome = parsed['tools']['http:chrome-for-testing'];
  if (!isRecord(chrome) || typeof chrome['version'] !== 'string') return null;
  return `Google Chrome for Testing ${chrome['version']}`;
}

function visualBrowserVersion(root: string): string | null {
  const result = capture(
    process.execPath,
    ['run', join(root, workspace.browserVersion)],
    { cwd: root }
  );
  if (result.status !== 0)
    throw new Error(`Cannot fingerprint visual renderer: ${result.stderr}`);
  return (
    chromeFingerprint(JSON.parse(result.stdout)) ??
    chromeVersionFromManifest(readFileSync(join(root, 'mise.toml'), 'utf8'))
  );
}

function chromeFingerprint(value: unknown): string | null {
  if (typeof value !== 'object' || value === null || !('chrome' in value))
    throw new Error('Invalid visual renderer fingerprint.');
  const chrome: unknown = value.chrome;
  if (chrome === null || typeof chrome === 'string') return chrome;
  throw new Error('Invalid visual renderer fingerprint.');
}

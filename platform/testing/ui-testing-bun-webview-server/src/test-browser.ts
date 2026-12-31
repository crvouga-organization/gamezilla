// @io-wall-ok filesystem environment

import { existsSync } from 'node:fs';
import { join, win32 } from 'node:path';
import { capture, findExecutable } from '@platform/os-server/command';
import { hostRuntime } from '@platform/os-server/host';

const CHROME_NAMES = [
  'google-chrome-stable',
  'google-chrome',
  'chromium-browser',
  'chromium',
  'brave-browser',
  'microsoft-edge',
  'chrome',
] as const;

function standardChromePaths(): readonly string[] {
  const mac = 'Google Chrome.app/Contents/MacOS/Google Chrome';
  return [
    join('/Applications', mac),
    join(hostRuntime.homeDirectory, 'Applications', mac),
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/snap/bin/chromium',
  ];
}

function windowsChromePaths(env: NodeJS.ProcessEnv): readonly string[] {
  const roots = [
    env['ProgramFiles'],
    env['ProgramFiles(x86)'],
    env['LOCALAPPDATA'],
  ].filter((root): root is string => root !== undefined && root !== '');
  return roots.map((root) =>
    win32.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe')
  );
}

export type ChromeHost = {
  readonly env: NodeJS.ProcessEnv;
  readonly platform: NodeJS.Platform;
  readonly which: (name: string) => string | null;
  readonly exists: (path: string) => boolean;
};

const HOST: ChromeHost = {
  env: process.env,
  platform: hostRuntime.platform,
  which: findExecutable,
  exists: existsSync,
};

export function findChrome(host: ChromeHost = HOST): string | null {
  const explicit = host.env['BUN_CHROME_PATH'];
  if (explicit !== undefined && explicit !== '') return explicit;
  if (host.platform === 'win32') {
    const installed = windowsChromePaths(host.env).find(host.exists);
    if (installed !== undefined) return installed;
  }
  for (const name of CHROME_NAMES) {
    const found = host.which(name);
    if (found !== null) return found;
  }
  return standardChromePaths().find((path) => host.exists(path)) ?? null;
}

type RunVersion = (
  argv: readonly [string, ...string[]],
  env?: NodeJS.ProcessEnv
) => { readonly exitCode: number; readonly stdout: string };

const runVersion: RunVersion = ([command, ...args], env) => {
  const result = capture(command, args, {
    timeoutMs: 10_000,
    ...(env === undefined ? {} : { env }),
  });
  return { exitCode: result.status ?? 1, stdout: result.stdout };
};

const WINDOWS_VERSION_COMMAND =
  '$v = (Get-Item -LiteralPath $env:CHROME_VERSION_PATH).VersionInfo; "$($v.ProductName) $($v.ProductVersion)"';

export function chromeVersion(
  path: string,
  platform: NodeJS.Platform = hostRuntime.platform,
  run: RunVersion = runVersion
): string | null {
  const result =
    platform === 'win32'
      ? run(
          [
            'powershell.exe',
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            WINDOWS_VERSION_COMMAND,
          ],
          { ...process.env, CHROME_VERSION_PATH: path }
        )
      : run([path, '--version']);
  if (result.exitCode !== 0) return null;
  const line = result.stdout.trim();
  return line === '' ? null : line;
}

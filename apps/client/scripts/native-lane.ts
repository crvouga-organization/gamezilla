// @io-wall-ok process
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { dependencies, devDependencies, version } from '../package.json';

export function nativeLane(tree: string, platform?: 'ios'): string {
  if (
    !tree.includes('MainActivity.java') ||
    !tree.includes('AppDelegate.swift')
  )
    throw new Error('Incomplete native runtime identity');
  const runtime =
    platform === 'ios'
      ? tree
          .split('\n')
          .filter((line) => !line.includes('apps/client/android/'))
          .join('\n')
      : tree;
  const plugins = Object.entries({ ...dependencies, ...devDependencies })
    .filter(
      ([name]) =>
        (platform !== 'ios' || name !== '@capacitor/android') &&
        (name.includes('capacitor') || name.startsWith('@capgo/'))
    )
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const identity = createHash('sha256')
    .update(runtime)
    .update(JSON.stringify(plugins))
    .digest('hex');
  return identity ===
    'e0def4f91651d14ce8d2cbbbda600c9befd9aeed346d546ed314a88510ecb9bc'
    ? version
    : version + '-' + identity;
}

export function installedLane(platform?: 'ios'): string {
  return nativeLane(
    execFileSync(
      'git',
      [
        'ls-tree',
        '-r',
        '--full-tree',
        'HEAD',
        'apps/client/android',
        'apps/client/ios',
        'apps/client/capacitor.config.ts',
      ],
      { encoding: 'utf8' }
    ),
    platform
  );
}

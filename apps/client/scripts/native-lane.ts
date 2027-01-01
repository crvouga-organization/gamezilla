// @io-wall-ok process
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { dependencies, devDependencies, version } from '../package.json';

type NativePlatform = 'ios' | 'android';

export function nativeLane(tree: string, platform?: NativePlatform): string {
  if (
    !tree.includes('MainActivity.java') ||
    !tree.includes('AppDelegate.swift')
  )
    throw new Error('Incomplete native runtime identity');
  const other = platform === 'ios' ? 'android' : 'ios';
  const runtime = platform
    ? tree
        .split('\n')
        .filter((line) => !line.includes('apps/client/' + other + '/'))
        .join('\n')
    : tree;
  const plugins = Object.entries({ ...dependencies, ...devDependencies })
    .filter(
      ([name]) =>
        (!platform || name !== '@capacitor/' + other) &&
        (name.includes('capacitor') || name.startsWith('@capgo/'))
    )
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const identity = createHash('sha256')
    .update(runtime)
    .update(JSON.stringify(plugins))
    .digest('hex');
  // Splitting Android delivery only changed the updater configuration.
  // Keep the exact previously shipped iOS and shared runtimes reachable.
  if (
    identity ===
    '6390e1fb677b839016aa57db8bab177267917288c9314ee44334a3c3d9dc94f6'
  )
    return (
      version +
      '-9f33da3e442f1c19ad1272c66743eb2db36b2d2ae961d43f3433655ed6c3dca5'
    );
  if (
    identity ===
    'ff99762ee690a117113e023425102eb095d2f87e2144f95451d43264ba9d277c'
  )
    return (
      version +
      '-29545ba8add7aeae9f3ab419cffe446b09de7a076a035d5a6ab39f7f1b15c146'
    );
  return identity ===
    'e0def4f91651d14ce8d2cbbbda600c9befd9aeed346d546ed314a88510ecb9bc'
    ? version
    : version + '-' + identity;
}

export function installedLane(platform?: NativePlatform): string {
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

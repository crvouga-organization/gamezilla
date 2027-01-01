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
  // These two resources only paint the launcher. They still trigger a
  // store build, but don't change which JS a native bridge can run.
  const runtime = tree
    .split('\n')
    .filter((line) => !platform || !line.includes('apps/client/' + other + '/'))
    .filter(
      (line) =>
        !/\tapps\/client\/android\/app\/src\/main\/res\/values(?:-night)?\/colors\.xml$/.test(
          line
        )
    )
    .join('\n');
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
  // Keep the exact previously shipped iOS runtime reachable.
  if (
    identity ===
    '6390e1fb677b839016aa57db8bab177267917288c9314ee44334a3c3d9dc94f6'
  )
    return (
      version +
      '-9f33da3e442f1c19ad1272c66743eb2db36b2d2ae961d43f3433655ed6c3dca5'
    );
  return version + '-' + identity;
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

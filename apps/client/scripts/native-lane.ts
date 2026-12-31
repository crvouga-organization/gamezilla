// @io-wall-ok process
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { dependencies, version } from '../package.json';

export function nativeLane(tree: string): string {
  if (
    !tree.includes('MainActivity.java') ||
    !tree.includes('AppDelegate.swift')
  )
    throw new Error('Incomplete native runtime identity');
  const plugins = Object.entries(dependencies)
    .filter(
      ([name]) => name.includes('capacitor') || name.startsWith('@capgo/')
    )
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const identity = createHash('sha256')
    .update(tree)
    .update(JSON.stringify(plugins))
    .digest('hex');
  return identity ===
    '0b83857e1dc4cc878f85448675a9bee9cd9f630c3920cf9d83bf8e7b457b076e'
    ? version
    : version + '-' + identity;
}

export function installedLane(): string {
  return nativeLane(
    execFileSync(
      'git',
      [
        'ls-tree',
        '-r',
        '--full-tree',
        'HEAD',
        'apps/client/android/app/src/main',
        'apps/client/android/app/build.gradle',
        'apps/client/android/app/capacitor.build.gradle',
        'apps/client/ios/App/App',
        'apps/client/ios/App/CapApp-SPM/Package.swift',
      ],
      { encoding: 'utf8' }
    )
  );
}

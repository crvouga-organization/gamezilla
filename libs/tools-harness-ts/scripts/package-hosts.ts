// @io-wall-ok filesystem platform
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { workspaceDirectories } from './ci-workspace-path';

export const PLATFORMS = {
  linux: { host: 'linux' },
  macos: { host: 'macos' },
  ios: { host: 'macos' },
} as const;

export type Platform = keyof typeof PLATFORMS;
export type Host = (typeof PLATFORMS)[Platform]['host'];

export const CI_RUNNER = 'ubuntu-24.04';

const DEFAULT_HOSTS: readonly Host[] = ['linux'];

export function isPlatform(value: unknown): value is Platform {
  return typeof value === 'string' && Object.hasOwn(PLATFORMS, value);
}

type Manifest = {
  readonly name?: string | undefined;
  readonly platforms?: unknown;
};

export function hostsOf(manifest: Manifest): readonly Host[] {
  if (!Array.isArray(manifest.platforms)) return DEFAULT_HOSTS;
  const hosts = new Set<Host>();
  for (const platform of manifest.platforms)
    if (isPlatform(platform)) hosts.add(PLATFORMS[platform].host);
  return [...hosts].sort();
}

export function currentHost(
  platform: NodeJS.Platform = process.platform
): Host | undefined {
  if (platform === 'darwin') return 'macos';
  if (platform === 'linux') return 'linux';
  return undefined;
}

function manifestOf(value: unknown, file: string): Manifest {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new TypeError(`${file} must be a JSON object`);
  const record: Readonly<Record<string, unknown>> = Object.fromEntries(
    Object.entries(value)
  );
  return {
    name: optionalName(record['name'], `${file} name`),
    platforms: record['platforms'],
  };
}

function optionalName(value: unknown, what: string): string | undefined {
  if (value === undefined || typeof value === 'string') return value;
  throw new TypeError(`${what} must be a string`);
}

export function workspaceManifests(root: string): readonly Manifest[] {
  return [...workspaceDirectories(root)].sort().map((dir) => {
    const file = join(root, dir, 'package.json');
    return manifestOf(JSON.parse(readFileSync(file, 'utf8')), file);
  });
}

function workspaceFilters(manifests: readonly Manifest[]): string[] {
  const relocated = manifests.some(
    ({ name }) =>
      name?.startsWith('@product/') || name?.startsWith('@platform/')
  );
  const legacy = manifests.some(
    ({ name }) => name?.startsWith('@libs/') || name?.startsWith('@pkgs/')
  );
  const filters = ['--filter=./apps/*'];
  if (legacy || !relocated)
    filters.push('--filter=./libs/*', '--filter=./pkgs/*');
  if (relocated)
    filters.push(
      '--filter=./product/*/*',
      '--filter=./product/games/*/*',
      '--filter=./platform/*/*'
    );
  return filters;
}

export function hostFilters(
  manifests: readonly Manifest[],
  host: Host
): readonly string[] {
  const named = (manifest: Manifest) => manifest.name !== undefined;
  const on = manifests.filter((m) => named(m) && hostsOf(m).includes(host));
  const off = manifests.filter((m) => named(m) && !hostsOf(m).includes(host));
  if (DEFAULT_HOSTS.includes(host))
    return [
      ...workspaceFilters(manifests),
      ...off.map((manifest) => `--filter=!${manifest.name}`),
    ];
  return on.map((manifest) => `--filter=${manifest.name}`);
}

function hasDeclaredPlatforms(manifest: Manifest): boolean {
  return Array.isArray(manifest.platforms);
}

export function ciFilters(manifests: readonly Manifest[]): readonly string[] {
  return [
    ...workspaceFilters(manifests),
    ...manifests
      .filter(
        (manifest) =>
          manifest.name !== undefined && hasDeclaredPlatforms(manifest)
      )
      .map((manifest) => `--filter=!${manifest.name}`),
  ];
}

export function isDefaultHost(host: Host): boolean {
  return DEFAULT_HOSTS.includes(host);
}

export function isHost(value: string): value is Host {
  return Object.values(PLATFORMS).some(({ host }) => host === value);
}

export const HOST_KEY_FILE = 'turbo-host-key.json';

export function writeHostKey(
  root: string,
  key: { readonly platform: string; readonly arch: string } = {
    platform: process.platform,
    arch: process.arch,
  }
): void {
  writeFileSync(
    join(root, HOST_KEY_FILE),
    `${JSON.stringify({ platform: key.platform, arch: key.arch }, null, 2)}\n`
  );
}

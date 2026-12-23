import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import * as z from 'zod';
import { parseConfig } from './hcl-parse';
import {
  stackDir,
  type Target,
  type TofuPaths,
  varFileArgs,
} from './tofu-command';

const BUILTIN_PROVIDER = /^terraform\.io\/builtin\//;

const MAX_STATE_RESOURCES = 10_000;

const resourceSchema = z
  .object({
    module: z.string().optional(),
    mode: z.enum(['managed', 'data']),
    type: z.string().min(1),
    name: z.string().min(1),
    provider: z.string(),
  })
  .passthrough();

const stateSchema = z
  .object({ resources: z.array(resourceSchema).max(MAX_STATE_RESOURCES) })
  .passthrough();

type StateResource = z.infer<typeof resourceSchema>;

function providerSource(provider: string): string {
  const match = /^provider\["([^"]+)"\]/.exec(provider);
  return match?.[1] ?? provider;
}

function addressOf(resource: StateResource): string {
  const local = `${resource.mode === 'data' ? 'data.' : ''}${resource.type}.${resource.name}`;
  return resource.module === undefined ? local : `${resource.module}.${local}`;
}

export function lockedProviders(lockText: string): ReadonlySet<string> {
  const sources = new Set<string>();
  for (const block of parseConfig(lockText).blocks) {
    const source = block.labels[0];
    if (block.type === 'provider' && source !== undefined) sources.add(source);
  }
  return sources;
}

function isRetired(source: string, locked: ReadonlySet<string>): boolean {
  return !BUILTIN_PROVIDER.test(source) && !locked.has(source);
}

export function retiredProviderAddresses(
  stateText: string,
  locked: ReadonlySet<string>
): string[] {
  if (stateText.trim() === '') return [];
  const state = stateSchema.parse(JSON.parse(stateText));
  const addresses = new Set<string>();
  for (const resource of state.resources)
    if (isRetired(providerSource(resource.provider), locked))
      addresses.add(addressOf(resource));
  return [...addresses].sort();
}

export function retiredStateRemoveArgs(
  paths: TofuPaths,
  target: Target,
  addresses: readonly string[]
): readonly string[] {
  assert.boundedLength(
    addresses,
    MAX_STATE_RESOURCES,
    'retiredStateRemoveArgs addresses are bounded by the state'
  );
  assert.ok(addresses.length > 0, 'retiredStateRemoveArgs needs an address');
  const backup = `${paths.cacheDir}/${target.stack}-${target.env ?? 'global'}-retired-providers.tfstate.backup`;
  return [
    `-chdir=${stackDir(paths, target.stack)}`,
    'state',
    'rm',
    '-no-color',
    '-lock-timeout=30s',
    `-backup=${backup}`,
    ...varFileArgs(paths, target),
    ...addresses,
  ];
}

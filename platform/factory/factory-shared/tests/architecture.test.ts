import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(import.meta.dirname, '../src');
const LAYERS: Readonly<Record<string, readonly string[]>> = {
  domain: [
    'checked-shape',
    'edit-policy',
    'invalid-proposal',
    'merge-plan',
    'paused',
    'retry',
    'schedule',
    'text',
    'unavailable',
    'work',
  ],
  ports: [
    'agent-ports',
    'host-ports',
    'operations-ports',
    'provider',
    'work-ports',
  ],
  useCases: ['console', 'control', 'merge-queue-run', 'scheduler', 'work-run'],
};
const ORDER = ['domain', 'ports', 'useCases'];
const CONTRACTS = '@platform/assert-shared/singleton';
const PROVIDER_WORDS = /github|gitlab|bitbucket|\bgh\b|\bjira\b|\blinear\b/i;

type Source = {
  readonly name: string;
  readonly text: string;
};

function sources(): readonly Source[] {
  return [...new Bun.Glob('*.ts').scanSync({ cwd: SRC })].map((file) => ({
    name: file.replace(/\.ts$/, ''),
    text: readFileSync(join(SRC, file), 'utf8'),
  }));
}

function depth(name: string): number {
  return ORDER.findIndex((layer) => (LAYERS[layer] ?? []).includes(name));
}

test('every module belongs to exactly one layer', () => {
  const listed = Object.values(LAYERS).flat().toSorted();
  expect(new Set(listed).size).toBe(listed.length);
  expect(
    sources()
      .map(({ name }) => name)
      .toSorted()
  ).toEqual(listed);
});

test('dependencies point inward: rules, then ports, then use cases', () => {
  const broken = sources().flatMap(({ name, text }) =>
    [...text.matchAll(/from '\.\/([^']*)'/g)]
      .map(([, target = '']) => target)
      .filter((target) => depth(target) > depth(name))
      .map((target) => `${name} -> ${target}`)
  );
  expect(broken).toEqual([]);
});

test('the package imports only itself and the contract assertions, and names no provider', () => {
  const all = sources();
  const outside = all.flatMap(({ name, text }) =>
    [...text.matchAll(/from '([^.'][^']*)'/g)]
      .map(([, target = '']) => target)
      .filter((target) => target !== CONTRACTS)
      .map((target) => `${name} -> ${target}`)
  );
  expect(outside).toEqual([]);
  expect(
    all.filter(({ text }) => PROVIDER_WORDS.test(text)).map(({ name }) => name)
  ).toEqual([]);
});

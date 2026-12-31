import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const INWARD: Readonly<Record<string, readonly string[]>> = {
  domain: ['domain'],
  ports: ['domain', 'ports'],
  app: ['domain', 'ports', 'app'],
  adapters: ['domain', 'ports', 'adapters'],
  composition: ['domain', 'ports', 'app', 'adapters', 'composition'],
  entry: ['domain', 'ports', 'app', 'adapters', 'composition', 'entry'],
};
const CORE = ['domain', 'ports', 'app'];
const PROVIDER_WORDS = /github|gitlab|bitbucket|\bgh\b|\bjira\b|\blinear\b/i;

type Source = {
  readonly path: string;
  readonly layer: string;
  readonly family: string | undefined;
  readonly text: string;
};

function sources(): readonly Source[] {
  const files = new Bun.Glob(`{${Object.keys(INWARD).join(',')}}/**/*.ts`);
  return [...files.scanSync({ cwd: ROOT })].map((file) => {
    const path = file.replaceAll('\\', '/');
    const [layer = '', family] = path.split('/');
    return {
      path,
      layer,
      family,
      text: readFileSync(join(ROOT, file), 'utf8'),
    };
  });
}

function imports(source: Source): readonly string[] {
  return [...source.text.matchAll(/from '(\.[^']*)'/g)]
    .map(([, target = '']) => posix.join(posix.dirname(source.path), target))
    .filter((to) => !to.startsWith('..'));
}

function outward(source: Source, to: string): boolean {
  const [layer = '', family] = to.split('/');
  const sideways =
    source.layer === 'adapters' &&
    layer === 'adapters' &&
    family !== source.family;
  return sideways || !(INWARD[source.layer] ?? []).includes(layer);
}

test('dependencies point inward, and adapter families never import each other', () => {
  const all = sources();
  expect(all.length).toBeGreaterThan(40);
  const broken = all.flatMap((source) =>
    imports(source)
      .filter((to) => outward(source, to))
      .map((to) => `${source.path} -> ${to}`)
  );
  expect(broken).toEqual([]);
});

test('the domain, the ports and the use cases name no provider', () => {
  const named = sources()
    .filter(
      ({ layer, text }) => CORE.includes(layer) && PROVIDER_WORDS.test(text)
    )
    .map(({ path }) => path);
  expect(named).toEqual([]);
});

test('only the composition root and the entries choose adapters', () => {
  const choosers = sources()
    .filter((source) =>
      imports(source).some((to) => to.startsWith('adapters/'))
    )
    .map(({ layer }) => layer);
  expect([...new Set(choosers)].toSorted()).toEqual([
    'adapters',
    'composition',
    'entry',
  ]);
});

import { expect, test } from 'bun:test';
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import {
  bundledRegistrations,
  ownedRegistrations,
} from '@product/test-world-harness/owned-registrations';
import {
  parameterSpecs,
  SPEC_PARAMETER_TYPES,
} from '@product/test-world-harness/spec-parameter-types';
import { PARAMETER_TYPES as LIGHT_CYCLES } from '../src/parameter-types-light-cycles';
import { PARAMETER_TYPES as PONG } from '../src/parameter-types-pong';

test.each(['journey', 'parameter'] as const)(
  '%s discovery checks all siblings before loading in canonical order',
  async (family) => {
    const file = (key: string) =>
      family === 'journey'
        ? key + '-journey.steps.ts'
        : 'parameter-types-' + key + '.ts';
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'registrations-')));
    const dir = join(root, 'src');
    const a = file('alpha');
    const b = file('beta');
    try {
      mkdirSync(dir);
      await expect(ownedRegistrations(family, dir, [])).rejects.toThrow('No ');
      writeFileSync(join(dir, b), 'export {}');
      writeFileSync(join(dir, a), 'export {}');
      expect(await ownedRegistrations(family, dir, [b, a])).toEqual([a, b]);
      await expect(ownedRegistrations(family, dir, [a, a])).rejects.toThrow(
        'Duplicate'
      );
      await expect(ownedRegistrations(family, dir, [a])).rejects.toThrow(
        'Incomplete'
      );
      symlinkSync(dir, join(root, 'alias'));
      await expect(
        ownedRegistrations(family, join(root, 'alias'), [a, b])
      ).rejects.toThrow('local');
      const target = join(root, 'outside.ts');
      writeFileSync(target, 'export {}');
      const extra = file('extra');
      for (const create of [
        (path: string) => symlinkSync(target, path),
        (path: string) => linkSync(target, path),
        (path: string) => mkdirSync(path),
        (path: string) => writeFileSync(path, ''),
      ]) {
        const path = join(dir, extra);
        create(path);
        await expect(
          ownedRegistrations(family, dir, [a, b, extra])
        ).rejects.toThrow('owned');
        await expect(ownedRegistrations(family, dir, [a, b])).rejects.toThrow(
          'Incomplete'
        );
        removeTree(path);
      }
    } finally {
      removeTree(root, { whenLocked: 'leave' });
    }
  }
);

test.each(['journey', 'parameter'] as const)(
  '%s browser discovery validates all lazy paths before executing a module',
  async (family) => {
    const key = (name: string) =>
      family === 'journey'
        ? './' + name + '-journey.steps.ts'
        : './parameter-types-' + name + '.ts';
    const events: string[] = [];
    const load = async () => events.push('loaded');
    expect(() => bundledRegistrations(family, {})).toThrow('No ');
    for (const invalid of [
      '../other.ts',
      './../other.ts',
      key('Bad'),
      key('not-local/sub'),
      key('bad#tag'),
      key('one--two'),
      key('encoded%2fpath'),
    ]) {
      expect(() =>
        bundledRegistrations(family, { [key('valid')]: load, [invalid]: load })
      ).toThrow();
    }
    expect(events).toEqual([]);
    const sorted = bundledRegistrations(family, {
      [key('beta')]: load,
      [key('alpha')]: load,
    });
    expect(sorted.map((item) => item.file)).toEqual([
      key('alpha').slice(2),
      key('beta').slice(2),
    ]);
    for (const item of sorted) await item.load();
    expect(events).toEqual(['loaded', 'loaded']);
  }
);

test('parameter modules require complete unique typed registrations in both discovery paths', () => {
  const spec = {
    name: 'first',
    regexp: /value/,
    transformer: (value: string) => value,
  };
  const entry = (...specs: unknown[]) => ({
    file: 'parameter-types.ts',
    module: { PARAMETER_TYPES: specs },
  });
  expect(() => parameterSpecs([])).toThrow('No parameter types');
  expect(() => parameterSpecs([entry()])).toThrow('nonempty');
  expect(() => parameterSpecs([{ file: 'bad', module: {} }])).toThrow(
    'nonempty'
  );
  for (const patch of [
    { name: '' },
    { name: 'other key' },
    { regexp: 'not a regexp' },
    { regexp: [] },
    { regexp: [/one/, null] },
    { transformer: false },
    { preferForRegexpMatch: 1 },
  ]) {
    expect(() => parameterSpecs([entry({ ...spec, ...patch })])).toThrow(
      'malformed'
    );
  }
  expect(() => parameterSpecs([entry(spec, spec)])).toThrow('duplicates');
  expect(() =>
    parameterSpecs([
      entry(spec),
      { ...entry(spec), file: 'parameter-types-more.ts' },
    ])
  ).toThrow('duplicates');
  const group = {
    ...spec,
    name: 'group',
    regexp: [/first/, /second/],
    preferForRegexpMatch: true,
  };
  expect(parameterSpecs([entry(spec, group)])).toEqual([spec, group]);
  const names = SPEC_PARAMETER_TYPES.map((item) => item.name);
  expect(names).toContain('actor');
  for (const parameter of [...PONG, ...LIGHT_CYCLES]) {
    expect(
      SPEC_PARAMETER_TYPES.find((item) => item.name === parameter.name)
    ).toEqual(parameter);
  }
  expect(new Set(names).size).toBe(names.length);
});

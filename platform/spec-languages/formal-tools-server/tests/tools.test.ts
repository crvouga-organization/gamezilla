import { expect, test } from 'bun:test';
import {
  field,
  flag,
  items,
  maybeNatural,
  naturals,
  texts,
} from '@platform/formal-tools-server/formal-json';
import { runTool } from '@platform/formal-tools-server/tool-run';

test('formal manifests distinguish absent values, unsigned counts and booleans', () => {
  const manifest = { checks: ['lean', 'tla'], bound: 0, enabled: false };
  expect(texts(field(manifest, 'checks'), 'checks')).toEqual(['lean', 'tla']);
  expect(flag(manifest.enabled, 'enabled')).toBe(false);
  expect(maybeNatural(manifest.bound, 'bound')).toBe(0);
  expect(maybeNatural(null, 'bound')).toBeNull();
  expect(() => items('lean', 'checks')).toThrow('list');
  expect(() => texts([42], 'checks')).toThrow('string');
  expect(() => naturals([1, -1], 'bounds')).toThrow('naturals');
  expect(() => flag(0, 'enabled')).toThrow('boolean');
});

test('a tool failure retains both streams and its actual exit status', () => {
  const result = runTool(
    process.execPath,
    ['-e', "console.log('started');console.error('failed');process.exit(7)"],
    { cwd: import.meta.dir }
  );
  expect(result.status).toBe(7);
  expect(result.output).toContain('started');
  expect(result.output).toContain('failed');
});

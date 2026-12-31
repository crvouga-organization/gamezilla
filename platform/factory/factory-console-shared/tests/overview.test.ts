import { expect, test } from 'bun:test';
import { factoryHealth } from '../src/health';
import { enabledSetting, readOverview } from '../src/overview';
import { item, overview, request, run } from './overview-fixture';

test('an overview from the console API is read as it was sent', () => {
  const sent = overview({
    status: { paused: false, pauses: [], autoMerge: [] },
    settings: [{ name: 'ENABLED', value: 'true', role: 'enabled' }],
    queue: [item()],
    triage: [],
    requests: [request()],
    factoryRuns: [run()],
    runs: [run({ id: 2 })],
  });
  expect(readOverview(JSON.parse(JSON.stringify(sent)))).toEqual(sent);
});

test('fields the console does not know are ignored', () => {
  const sent = { ...overview({ runs: [run()] }), later: { added: true } };
  expect(readOverview(sent).runs).toHaveLength(1);
});

test('a reply of another shape is refused', () => {
  expect(() => readOverview({ name: 'example' })).toThrow(
    'the console overview does not have the expected shape'
  );
  expect(() =>
    readOverview({ ...overview(), runs: [{ ...run(), phase: 'sleeping' }] })
  ).toThrow(TypeError);
});

test('the on/off setting is found by its role, not by its name', () => {
  const settings = [
    { name: 'MODEL', value: 'small' },
    { name: 'ANY_NAME', value: 'false', role: 'enabled' as const },
  ];
  expect(enabledSetting(overview({ settings }))?.name).toBe('ANY_NAME');
  expect(enabledSetting(overview())).toBeUndefined();
});

test('health reads paused before off, and a run in progress before idle', () => {
  const off = [{ name: 'ON', value: 'false', role: 'enabled' as const }];
  const paused = { paused: true, pauses: [], autoMerge: [] };
  expect(factoryHealth(undefined)).toBe('loading');
  expect(factoryHealth(overview({ status: paused, settings: off }))).toBe(
    'paused'
  );
  expect(factoryHealth(overview({ settings: off }))).toBe('off');
  expect(
    factoryHealth(overview({ factoryRuns: [run({ phase: 'running' })] }))
  ).toBe('running');
  expect(factoryHealth(overview({ factoryRuns: [run()] }))).toBe('idle');
});

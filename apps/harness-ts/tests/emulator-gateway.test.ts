import { expect, test } from 'bun:test';
import { isEmulatorRequest } from '../src/emulator-gateway';

const request = {
  type: 'harness-emulator-request',
  page: 'test',
  emulator: 'notifications',
  method: 'POST',
  path: '/__admin?active=1',
  headers: [
    ['x-tag', 'one'],
    ['x-tag', 'two'],
  ],
  body: new ArrayBuffer(5),
};
test('emulator messages require a complete structured request', () => {
  expect(isEmulatorRequest(request)).toBe(true);
  expect(
    isEmulatorRequest({ ...request, method: 'GET', headers: [], body: null })
  ).toBe(true);
  for (const invalid of [
    null,
    {},
    { type: request.type },
    ...Object.keys(request).map((k) => ({ ...request, [k]: undefined })),
    { ...request, page: '' },
    { ...request, emulator: '' },
    { ...request, method: '' },
    { ...request, method: 'BAD METHOD' },
    { ...request, method: 'GET' },
    { ...request, method: 'HEAD' },
    { ...request, path: 'relative' },
    { ...request, body: 'text' },
  ])
    expect(isEmulatorRequest(invalid)).toBe(false);
});
test('gateway headers preserve pairs and reject malformed and sparse tuples', () => {
  for (const headers of [
    null,
    {},
    new Array(1),
    [[42, 'ok']],
    [['x']],
    [['bad name', 'one']],
    [['x', 'a\nb']],
    ['x'],
    [['a', null]],
    [['a', 'b', 'c']],
  ]) {
    expect(isEmulatorRequest({ ...request, headers })).toBe(false);
  }
});

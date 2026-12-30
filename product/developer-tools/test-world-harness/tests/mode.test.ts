import { expect, test } from 'bun:test';
import {
  harnessSeed,
  installHarnessApiOrigin,
  webviewOrigins,
} from '../src/mode';

test('explicit seeds take priority over the defaults of every harness mode', () => {
  for (const mode of ['real', 'fast', 'stack'] as const) {
    expect(harnessSeed(mode, 0)).toBe(0);
    expect(harnessSeed(mode, 42)).toBe(42);
  }
  expect(harnessSeed('fast')).toBe(1);
  expect(harnessSeed('real')).toBe(1);
  const seed = harnessSeed('stack');
  expect(Number.isInteger(seed)).toBe(true);
  expect(seed).toBeGreaterThanOrEqual(0);
  expect(seed).toBeLessThan(2 ** 31);
});

test('overlapping listeners restore the original API origin even when the first listener closes first', () => {
  const before = process.env['VITE_API_URL'];
  const first = installHarnessApiOrigin('http://127.0.0.1:5001');
  const last = installHarnessApiOrigin('http://127.0.0.1:5002');
  try {
    first();
    expect(webviewOrigins().apiOrigin).toBe('http://127.0.0.1:5002');
    first();
    last();
    expect(process.env['VITE_API_URL']).toBe(before);
  } finally {
    last();
    first();
  }
});

test('listener cleanup leaves a new external API override in place', () => {
  const before = process.env['VITE_API_URL'];
  const restore = installHarnessApiOrigin('http://127.0.0.1:5001');
  try {
    process.env['VITE_API_URL'] = 'http://127.0.0.1:5002';
    restore();
    expect(webviewOrigins().apiOrigin).toBe('http://127.0.0.1:5002');
  } finally {
    restore();
    if (before === undefined) delete process.env['VITE_API_URL'];
    else process.env['VITE_API_URL'] = before;
  }
});

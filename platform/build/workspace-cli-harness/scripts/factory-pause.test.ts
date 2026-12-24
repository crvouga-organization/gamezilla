import { expect, test } from 'bun:test';
import {
  describeStatus,
  type Gh,
  pauseFactory,
  readStatus,
  resumeFactory,
} from './factory-pause';

type Call = readonly string[];

function fakeGh(state: {
  issues: { number: number; title: string; url: string }[];
  pulls: { number: number; armed: boolean }[];
  failDisarm?: number;
}): { gh: Gh; calls: Call[] } {
  const calls: Call[] = [];
  const gh: Gh = (args) => {
    calls.push(args);
    const [cmd, sub] = args;
    if (cmd === 'issue' && sub === 'list')
      return { ok: true, text: JSON.stringify(state.issues) };
    if (cmd === 'pr' && sub === 'list')
      return {
        ok: true,
        text: JSON.stringify(
          state.pulls.map((p) => ({
            number: p.number,
            title: `PR ${p.number}`,
            url: `https://github.com/o/r/pull/${p.number}`,
            autoMergeRequest: p.armed ? { enabledAt: 'x' } : null,
          }))
        ),
      };
    if (cmd === 'issue' && sub === 'create')
      return { ok: true, text: 'https://github.com/o/r/issues/99\n' };
    if (cmd === 'pr' && sub === 'merge')
      return Number(args[2]) === state.failDisarm
        ? { ok: false, text: 'boom' }
        : { ok: true, text: '' };
    return { ok: true, text: '' };
  };
  return { gh, calls };
}

const OPTIONS = {
  reason: 'monorepo restructure',
  disarm: true,
  except: [],
  nowIso: '2026-12-24T00:00:00Z',
};

test('status fails closed when GitHub cannot be read', () => {
  const gh: Gh = () => ({ ok: false, text: 'rate limited' });
  expect(() => readStatus('o/r', gh)).toThrow('rate limited');
});

test('pause opens the labeled issue before it disarms any PR', () => {
  const { gh, calls } = fakeGh({
    issues: [],
    pulls: [
      { number: 1, armed: true },
      { number: 2, armed: false },
      { number: 3, armed: true },
    ],
  });
  const result = pauseFactory('o/r', gh, OPTIONS);
  expect(result.alreadyPaused).toBe(false);
  expect(result.issue.number).toBe(99);
  expect(result.disarmed).toEqual([1, 3]);
  const create = calls.findIndex((c) => c[0] === 'issue' && c[1] === 'create');
  const first = calls.findIndex((c) => c[0] === 'pr' && c[1] === 'merge');
  expect(create).toBeGreaterThanOrEqual(0);
  expect(create).toBeLessThan(first);
  expect(calls.find((c) => c[1] === 'create')).toContain('factory-paused');
  expect(
    calls.some((c) => c[1] === 'merge' && c.includes('--disable-auto'))
  ).toBe(true);
});

test('pause is idempotent and does not open a second issue', () => {
  const { gh, calls } = fakeGh({
    issues: [{ number: 7, title: 'Software factory paused', url: 'u' }],
    pulls: [{ number: 4, armed: true }],
  });
  const result = pauseFactory('o/r', gh, OPTIONS);
  expect(result.alreadyPaused).toBe(true);
  expect(result.issue.number).toBe(7);
  expect(calls.some((c) => c[0] === 'issue' && c[1] === 'create')).toBe(false);
  expect(result.disarmed).toEqual([4]);
});

test('--except and --keep-armed leave auto-merge alone', () => {
  const state = {
    issues: [],
    pulls: [
      { number: 1, armed: true },
      { number: 2, armed: true },
    ],
  };
  const excepted = pauseFactory('o/r', fakeGh(state).gh, {
    ...OPTIONS,
    except: [2],
  });
  expect(excepted.disarmed).toEqual([1]);
  const kept = fakeGh(state);
  const result = pauseFactory('o/r', kept.gh, { ...OPTIONS, disarm: false });
  expect(result.disarmed).toEqual([]);
  expect(kept.calls.some((c) => c[0] === 'pr' && c[1] === 'merge')).toBe(false);
});

test('a PR that cannot be disarmed is reported, not hidden', () => {
  const { gh } = fakeGh({
    issues: [],
    pulls: [
      { number: 1, armed: true },
      { number: 2, armed: true },
    ],
    failDisarm: 1,
  });
  const result = pauseFactory('o/r', gh, OPTIONS);
  expect(result.disarmed).toEqual([2]);
  expect(result.failed).toEqual(['#1: boom']);
});

test('resume closes every pause issue and is a no-op when running', () => {
  const paused = fakeGh({
    issues: [
      { number: 7, title: 't', url: 'u' },
      { number: 8, title: 't', url: 'u' },
    ],
    pulls: [],
  });
  expect(resumeFactory('o/r', paused.gh, 'now')).toEqual({
    closed: [7, 8],
    wasPaused: true,
  });
  const running = fakeGh({ issues: [], pulls: [] });
  expect(resumeFactory('o/r', running.gh, 'now')).toEqual({
    closed: [],
    wasPaused: false,
  });
  expect(running.calls.some((c) => c[1] === 'close')).toBe(false);
});

test('status text warns when armed PRs remain while paused', () => {
  const { gh } = fakeGh({
    issues: [{ number: 7, title: 't', url: 'u' }],
    pulls: [{ number: 5, armed: true }],
  });
  const text = describeStatus(readStatus('o/r', gh));
  expect(text).toContain('PAUSED');
  expect(text).toContain('#5');
  expect(text).toContain('can still land');
});

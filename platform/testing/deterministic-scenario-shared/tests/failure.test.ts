import { describe, expect, test } from 'bun:test';
import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { FailureKind } from '@platform/deterministic-scenario-shared/failure';
import {
  describeFailure,
  isTestInfrastructureFrame,
  JudgedError,
  productFrame,
} from '@platform/deterministic-scenario-shared/failure';

const SITE = { phase: 'steps', step: 0, action: null, virtualMs: 0 } as const;

function failed(
  error: unknown,
  kind: FailureKind = 'invariant',
  invariant: string | null = 'mailbox.everything-arrives'
) {
  return describeFailure({
    family: 'test/mailbox',
    kind,
    invariant,
    error,
    site: SITE,
  });
}

function thrownAt(message: string, ...frames: readonly string[]): Error {
  const error = new Error(message);
  error.stack = [message, ...frames.map((frame) => `    at ${frame}`)].join(
    '\n'
  );
  return error;
}

describe('the fingerprint of a failure', () => {
  test('ignores counts, ids and where in the scenario it happened', () => {
    const one = failed(
      new Error('3 letters missing for 0c9f1a52-1111-4222-8333-abcdefabcdef')
    );
    const other = describeFailure({
      family: 'test/mailbox',
      kind: 'invariant',
      invariant: 'mailbox.everything-arrives',
      error: new Error(
        '41 letters missing for 7d9f1a52-1111-4222-8333-abcdefabcdef'
      ),
      site: { phase: 'settle', step: 9, action: 'post', virtualMs: 40 },
    });
    expect(other.fingerprint).toBe(one.fingerprint);
  });

  test('leaves out evidence that differs from scenario to scenario', () => {
    const lost = (evidence: string) =>
      failed(new BrokenContract('a letter was lost', evidence));
    const one = lost('ann wrote e2e4, bob read nothing');
    const other = lost('bob wrote h5v, ann read nothing');
    expect(other.fingerprint).toBe(one.fingerprint);
    expect(one.message).toBe(
      'a letter was lost: ann wrote e2e4, bob read nothing'
    );
    expect(
      failed(new BrokenContract('a letter was torn', '')).fingerprint
    ).not.toBe(one.fingerprint);
  });

  test('separates another contract, another message and another crash site', () => {
    const base = failed(new Error('letters missing')).fingerprint;
    const others = [
      failed(new Error('letters missing'), 'invariant', 'mailbox.other'),
      failed(new Error('letters torn')),
      failed(
        thrownAt('letters missing', 'post (/r/pkgs/mail-server-ts/src/a.ts:1)'),
        'crash',
        null
      ),
      failed(
        thrownAt('letters missing', 'post (/r/pkgs/mail-server-ts/src/b.ts:1)'),
        'crash',
        null
      ),
    ].map(({ fingerprint }) => fingerprint);
    expect(new Set([base, ...others]).size).toBe(5);
  });

  test('does not change when a crash moves to another line', () => {
    const at = (line: number) =>
      failed(
        thrownAt('jammed', `post (/r/pkgs/mail-server-ts/src/a.ts:${line}:3)`),
        'crash',
        null
      ).fingerprint;
    expect(at(10)).toBe(at(250));
  });
});

test('a failure describes the first cause, not the wrapper around it', () => {
  const cause = new RangeError('it is jammed');
  const verdict = { kind: 'invariant', invariant: 'x' } as const;
  const { errorName, message } = failed(
    new JudgedError('invariant x is broken', verdict, cause)
  );
  expect([errorName, message]).toEqual(['RangeError', 'it is jammed']);
});

test('test code and product code are told apart by their path', () => {
  const frames = [
    'platform/testing/deterministic-scenario-shared/src/system-session.ts:9 takeStep',
    'platform/room/room-harness/src/clients.ts:4 attach',
    'platform/room/room-server/tests/log.test.ts:2 <anonymous>',
    'platform/room/room-server/src/log.ts:7 append',
  ];
  expect(frames.map(isTestInfrastructureFrame)).toEqual([
    true,
    true,
    true,
    false,
  ]);
  expect(productFrame(frames)).toBe(
    'platform/room/room-server/src/log.ts:7 append'
  );
  expect(productFrame(frames.slice(0, 3))).toBeNull();
});

test('a crash in a moved package keeps the recorded source and fingerprint', () => {
  const legacy = ['pkgs', 'clock-shared-ts', 'src', 'wall.ts'].join('/');
  const current = import.meta.resolve('@platform/clock-shared/wall');
  const crashAt = (file: string) =>
    failed(thrownAt('jammed', `now (${file}:10:3)`), 'crash', null);
  const recorded = crashAt(`/before/${legacy}`);
  expect(recorded.frames).toEqual([`${legacy}:10 now`]);
  expect(crashAt(current).frames).toEqual(recorded.frames);
  expect(crashAt(current).fingerprint).toBe(recorded.fingerprint);
});

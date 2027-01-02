import { expect, mock, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Decision } from '@platform/policy-shared/decision';
import { createRatedStartGate } from '@product/game-puzzle-client/use-rated-start-gate';
import { ACTION } from '@product/permissions-shared/permission-catalog';
import { createRoot, createSignal, flush } from 'solid-js';

const ALLOWED: Decision = { allowed: true, policyVersion: 'test' };
const LIMITED_ALLOWED: Decision = { ...ALLOWED, limit: 20, remaining: 1 };
const DENIED: Decision = {
  allowed: false,
  reason: 'quota_exhausted',
  policyVersion: 'test',
};

function mountGate(permission: Decision, loading = false) {
  const [can, setPermission] = createSignal(permission);
  const [isLoading, setLoading] = createSignal(loading);
  const consume = mock(async () => DENIED);
  const fixture = createRoot((dispose) => ({
    gate: createRatedStartGate(
      { can, isLoading, consume },
      createHarnessClock()
    ),
    setPermission,
    setLoading,
    consume,
    [Symbol.dispose]: dispose,
  }));
  flush();
  return fixture;
}

test('unlimited rated policy starts without calling consume', async () => {
  using fixture = mountGate(ALLOWED);
  const { gate, consume } = fixture;
  expect(await gate.start('puzzle-1')).toBe(true);
  expect(consume).not.toHaveBeenCalled();
});

test('a repeat picked by Next costs nothing but cannot start past the guest limit', async () => {
  using fixture = mountGate({ ...LIMITED_ALLOWED, remaining: 1 });
  const { gate, consume, setPermission } = fixture;
  expect(await gate.start('played', 'repeat')).toBe(true);
  expect(consume).not.toHaveBeenCalled();

  consume.mockResolvedValueOnce(ALLOWED);
  expect(await gate.start('last')).toBe(true);
  setPermission(DENIED);
  flush();
  expect(gate.denial()).toBeNull();
  expect(await gate.start('played', 'repeat')).toBe(false);
  expect(gate.denial()).toBe(DENIED);

  setPermission(ALLOWED);
  flush();
  expect(gate.denial()).toBeNull();
  expect(await gate.start('played', 'repeat')).toBe(true);
  expect(consume).toHaveBeenCalledTimes(1);
});

test('clears a guest denial after permissions finish loading and allow a fresh start', async () => {
  using fixture = mountGate(DENIED);
  const { gate, setPermission, setLoading, consume } = fixture;
  expect(await gate.start('puzzle-1')).toBe(false);
  flush();
  expect(gate.denial()).toBe(DENIED);

  setLoading(true);
  setPermission(LIMITED_ALLOWED);
  flush();
  expect(gate.denial()).toBe(DENIED);

  setLoading(false);
  flush();
  expect(gate.denial()).toBeNull();
  consume.mockResolvedValueOnce(ALLOWED);
  expect(await gate.start('puzzle-2')).toBe(true);
});

test('clears a denial recorded while an allowed permission sample is still loading', async () => {
  using fixture = mountGate(LIMITED_ALLOWED, true);
  const { gate, setLoading } = fixture;
  expect(await gate.start('puzzle-1')).toBe(false);
  flush();
  expect(gate.denial()).toBe(DENIED);

  setLoading(false);
  flush();
  expect(gate.denial()).toBeNull();
});

test('clears a denial when a known permission changes from denied to allowed', async () => {
  using fixture = mountGate(DENIED);
  const { gate, setPermission } = fixture;
  expect(await gate.start('puzzle-1')).toBe(false);
  flush();
  expect(gate.denial()).toBe(DENIED);

  setPermission(ALLOWED);
  flush();
  expect(gate.denial()).toBeNull();
});

test('keeps a consume denial while permissions remain known and allowed', async () => {
  using fixture = mountGate(LIMITED_ALLOWED);
  const { gate, setPermission } = fixture;
  expect(await gate.start('puzzle-1')).toBe(false);
  flush();
  expect(gate.denial()).toBe(DENIED);

  setPermission({ ...LIMITED_ALLOWED, remaining: 1 });
  flush();
  expect(gate.denial()).toBe(DENIED);
});

test('keeps a consume denial through a loading cycle when the permission stays allowed', async () => {
  using fixture = mountGate(LIMITED_ALLOWED);
  const { gate, setLoading } = fixture;
  expect(await gate.start('puzzle-1')).toBe(false);
  flush();
  expect(gate.denial()).toBe(DENIED);

  setLoading(true);
  flush();
  expect(gate.denial()).toBe(DENIED);

  setLoading(false);
  flush();
  expect(gate.denial()).toBe(DENIED);
});

test('denies starting a puzzle when puzzlePlayStart is exhausted even if puzzleRatedSolve is allowed', async () => {
  const playDenied: Decision = {
    allowed: false,
    reason: 'quota_exhausted',
    policyVersion: 'test',
    unlockRef: ACTION.puzzlePlayStart,
  };
  const [playDecision, setPlayDecision] = createSignal<Decision>(playDenied);
  const consume = mock(async () => ALLOWED);
  using fixture = createRoot((dispose) => ({
    gate: createRatedStartGate(
      {
        can: (action) =>
          action === ACTION.puzzlePlayStart ? playDecision() : LIMITED_ALLOWED,
        isLoading: () => false,
        consume,
      },
      createHarnessClock()
    ),
    [Symbol.dispose]: dispose,
  }));
  flush();

  expect(await fixture.gate.start('puzzle-1')).toBe(false);
  expect(consume).not.toHaveBeenCalled();
  expect(fixture.gate.denial()).toBe(playDenied);

  setPlayDecision(LIMITED_ALLOWED);
  flush();
  expect(fixture.gate.denial()).toBeNull();
  expect(await fixture.gate.start('puzzle-1')).toBe(true);
  expect(consume).toHaveBeenCalledTimes(1);
});

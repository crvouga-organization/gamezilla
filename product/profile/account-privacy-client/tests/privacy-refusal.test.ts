import { expect, test } from 'bun:test';
import {
  createPrivacyRefusal,
  privacyDenial,
} from '@product/account-privacy-client/privacy-denial';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { createRoot, createSignal, flush } from 'solid-js';

const proof = {
  allowed: false,
  policyVersion: '1',
  reason: 'requires_recent_proof',
} as const;
const offline = { ...proof, reason: 'requires_connection' } as const;
const initial = { account: 'alice', proof: 101, online: true };

test('online-only refusals without policy metadata still explain recovery for the right action', () => {
  for (const action of [
    PERMISSION.profileExportData,
    PERMISSION.profileDeleteAccount,
  ]) {
    const failure = {
      rule: action,
      code: 'OFFLINE',
      message: 'This action needs a connection.',
    };
    expect(privacyDenial(failure, action, '1')).toEqual({
      ...offline,
      unlockRef: `${action}#requires_connection`,
    });
    expect(
      privacyDenial({ ...failure, code: 'requires_recent_proof' }, action, '1')
    ).toEqual({
      ...proof,
      unlockRef: `${action}#requires_recent_proof`,
    });
    expect(
      privacyDenial({ ...failure, code: 'unknown' }, action, '1')
    ).toBeNull();
  }
});

function fixture() {
  return createRoot((dispose) => {
    const [current, setCurrent] = createSignal(initial);
    const refusal = createPrivacyRefusal(current);
    const update = (change: Partial<typeof initial>) => {
      setCurrent((before) => ({ ...before, ...change }));
      flush();
    };
    return { ...refusal, update, [Symbol.dispose]: dispose };
  });
}

test('only a new sign-in clears a proof refusal for the same account', () => {
  using attempt = fixture();
  attempt.begin()(proof);
  flush();
  expect(attempt.denial()).toEqual(proof);
  attempt.update({ online: false });
  attempt.update({ online: true });
  attempt.update({ proof: 101 });
  expect(attempt.denial()).toEqual(proof);
  attempt.update({ proof: 202 });
  expect(attempt.denial()).toBeNull();
});

test('a connection refusal waits for a change in connectivity', () => {
  using attempt = fixture();
  attempt.update({ online: false });
  attempt.begin()(offline);
  attempt.update({ proof: 202 });
  expect(attempt.denial()).toEqual(offline);
  attempt.update({ online: true });
  expect(attempt.denial()).toBeNull();
});

test('responses from before reauthentication or reconnect cannot block fresh access', () => {
  using attempt = fixture();
  const beforeSignIn = attempt.begin();
  attempt.update({ proof: 202 });
  beforeSignIn(proof);
  flush();
  expect(attempt.denial()).toBeNull();
  const beforeReconnect = attempt.begin();
  attempt.update({ online: false });
  attempt.update({ online: true });
  beforeReconnect(offline);
  flush();
  expect(attempt.denial()).toBeNull();
});

test('a late refusal cannot overwrite the current account’s own refusal', () => {
  using attempt = fixture();
  const alice = attempt.begin();
  attempt.update({ account: 'bob' });
  attempt.begin()(offline);
  alice(proof);
  flush();
  expect(attempt.denial()).toEqual(offline);
  attempt.update({ account: 'alice' });
  expect(attempt.denial()).toBeNull();
});

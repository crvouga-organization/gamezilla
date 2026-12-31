import { present } from '@platform/assert-shared/present';
import {
  connectPasskeyFlow,
  createPasskeyAccountFlow,
  lastPasskeyOf,
  recoverWithCodeFlow,
  renewRecoveryCodeFlow,
  signInWithPasskeyFlow,
} from '@platform/sign-in-inhouse-harness/passkey-flows';
import { requireActor } from '@platform/sign-in-inhouse-harness/types';
import fc from 'fast-check';
import { clientOf, itself, onDevice, passkeyKey } from './device-actions';
import { recoveryCodesTold } from './sign-in-codes';
import {
  somebodyIsIn,
  somebodyKeepsAPasskey,
  somebodyWasToldACode,
} from './sign-in-moments';
import { account, anyDevice } from './sign-in-people';
import type { SignInWorld } from './sign-in-world';

type PasskeyUse = { readonly clientId: string; readonly keptBy: string };
type CodeUse = { readonly clientId: string; readonly nth: number };

export const createPasskeyAccount = onDevice<string>(
  'createPasskeyAccount',
  itself,
  {
    perform: (world, _id, actor) => createPasskeyAccountFlow(world, actor),
    weight: 2,
    sample: anyDevice,
    describe: () => ({ kind: 'prove' }),
    registers: true,
  }
);

export const signInWithPasskey = onDevice<PasskeyUse>(
  'signInWithPasskey',
  clientOf,
  {
    perform: (world, { keptBy }, actor) =>
      signInWithPasskeyFlow(world, actor, requireActor(world.clients, keptBy)),
    weight: 3,
    enabled: somebodyKeepsAPasskey,
    sample: (world) =>
      fc.record({ clientId: anyDevice(world), keptBy: anyDevice(world) }),
    describe: (world, { keptBy }) => ({
      kind: 'prove',
      proves: passkeyKey(lastPasskeyOf(requireActor(world.clients, keptBy))),
    }),
  }
);

export const connectPasskey = onDevice<string>('connectPasskey', itself, {
  perform: (world, _id, actor) => connectPasskeyFlow(world, actor),
  weight: 1.5,
  enabled: somebodyIsIn,
  sample: account,
  describe: () => ({ kind: 'connect' }),
  registers: true,
});

function codeTold(world: SignInWorld, nth: number): string | null {
  return recoveryCodesTold(world).at(-nth) ?? null;
}

export const recoverWithCode = onDevice<CodeUse>('recoverWithCode', clientOf, {
  perform: async (world, { nth }, actor) =>
    recoverWithCodeFlow(
      world,
      actor,
      present(codeTold(world, nth), 'recovery code somebody was told')
    ),
  weight: 2,
  enabled: somebodyWasToldACode,
  sample: (world) =>
    fc.record({
      clientId: anyDevice(world),
      nth: fc.integer({ min: 1, max: 3 }),
    }),
  possible: (world, { nth }) => codeTold(world, nth) !== null,
  describe: (world, { nth }) => ({
    kind: 'recover',
    code: codeTold(world, nth),
  }),
  registers: true,
});

export const renewRecoveryCode = onDevice<string>('renewRecoveryCode', itself, {
  perform: (world, _id, actor) => renewRecoveryCodeFlow(world, actor),
  weight: 0.7,
  enabled: somebodyKeepsAPasskey,
  sample: account,
  describe: () => ({}),
  registers: true,
});

import type { ActorState } from '@platform/sign-in-inhouse-harness/types';
import type { SignInWorld } from './sign-in-world';

export function whoIsIn({ clients }: SignInWorld): readonly string[] {
  return [...clients.values()]
    .filter(({ bearer }) => bearer !== null)
    .map(({ id }) => id);
}

export const somebodyIsIn = (world: SignInWorld): boolean =>
  whoIsIn(world).length > 0;

export const somebodyCame = ({ trouble }: SignInWorld): boolean =>
  (trouble.last?.methods.size ?? 0) > 0;

export const appleIsUsed = ({ trouble }: SignInWorld): boolean =>
  [...(trouble.last?.methods.values() ?? [])].some(
    ({ provider }) => provider === 'apple'
  );

export const somebodyKeepsAPasskey = ({ clients }: SignInWorld): boolean =>
  [...clients.values()].some(({ keychain }) => keychain.kept().length > 0);

export const somebodyWasToldACode = ({ facts }: SignInWorld): boolean =>
  facts.codes.size > 0;

export const hasStarted = ({ trouble }: SignInWorld): boolean =>
  trouble.last !== null;

export function asked({ clients }: SignInWorld): readonly ActorState[] {
  return [...clients.values()].filter(
    ({ pendingLink }) => pendingLink !== null
  );
}

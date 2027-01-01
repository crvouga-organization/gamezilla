import type { PasskeyClient } from '@platform/sign-in-shared/passkey-client';
import { type Accessor, createSignal } from 'solid-js';
import { usePasskeyLabel } from './passkey-label-context';
import type { PasskeyWays } from './passkey-method-row';

type Start = (runner: () => Promise<void>) => Promise<void>;

export type PasskeyAttempts = {
  readonly choices: PasskeyWays | null;
  readonly triedToReturn: Accessor<boolean>;
  readonly recovering: Start;
  readonly reset: () => void;
};

export function usePasskeyAttempts(args: {
  readonly passkeys: PasskeyClient | undefined;
  readonly playerId: Accessor<string>;
  readonly start: Start;
}): PasskeyAttempts {
  const { passkeys } = args;
  const [triedToReturn, setTriedToReturn] = createSignal(false);
  const attempt = (back: boolean, runner: () => Promise<void>) => {
    setTriedToReturn(back);
    return args.start(runner);
  };
  const reset = () => setTriedToReturn(false);
  const recovering: Start = (runner) => attempt(true, runner);
  if (passkeys === undefined)
    return { choices: null, triedToReturn, recovering, reset };
  const label = usePasskeyLabel(args.playerId);
  return {
    choices: {
      create: () => {
        const name = label();
        void attempt(false, () =>
          passkeys.attempt({ purpose: 'create', name })
        );
      },
      signIn: () =>
        void attempt(true, () => passkeys.attempt({ purpose: 'sign-in' })),
    },
    triedToReturn,
    recovering,
    reset,
  };
}

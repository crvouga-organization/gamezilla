import { deferredModule } from '@platform/async-shared/deferred';
import type { PasskeyDevice } from '@platform/sign-in-inhouse-shared/passkey-ceremony';
import type {
  PasskeyClient,
  UnsavedRecoveryCode,
} from '@platform/sign-in-shared/passkey-client';
import type { SignInCtx } from './auth-client-oauth';

const PASSKEY_REQUESTS = deferredModule(() => import('./passkey-requests'));

function createUnsavedCode(): UnsavedRecoveryCode & {
  keep(code: string): void;
} {
  const listeners = new Set<() => void>();
  let unsaved: string | null = null;
  const publish = (next: string | null): void => {
    unsaved = next;
    for (const listener of listeners) listener();
  };
  return {
    getSnapshot: () => unsaved,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    clear: () => publish(null),
    keep: publish,
  };
}

export function createPasskeyClient(
  ctx: SignInCtx,
  device: PasskeyDevice
): PasskeyClient {
  const unsavedRecoveryCode = createUnsavedCode();
  const args = { ctx, device, keep: unsavedRecoveryCode.keep };
  return {
    unsavedRecoveryCode,
    async createAccount(label) {
      const { registerPasskey } = await PASSKEY_REQUESTS.load();
      await registerPasskey(args, { purpose: 'create', name: label });
    },
    async signIn() {
      const { signInWithPasskey } = await PASSKEY_REQUESTS.load();
      await signInWithPasskey(args);
    },
    async connect(label) {
      const { registerPasskey } = await PASSKEY_REQUESTS.load();
      await registerPasskey(args, { purpose: 'connect', name: label });
    },
    async recover(code) {
      const { registerPasskey } = await PASSKEY_REQUESTS.load();
      await registerPasskey(args, { purpose: 'recover', code });
    },
    async renewRecoveryCode() {
      const { renewRecoveryCode } = await PASSKEY_REQUESTS.load();
      await renewRecoveryCode(args);
    },
  };
}

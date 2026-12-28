import { deferredModule } from '@platform/async-client/deferred-component';
import { createSecureStorageItemOptional } from '@platform/secure-storage-client/solid';
import { defineContext } from '@platform/solid-context-client/define-context';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useAfterOpeningReveal } from '@platform/ui-semantic-client/semantic-action';
import { useLocalDbReady } from '@product/app-env-client/local-db-ready-context';
import { useAuthClientPort } from '@product/auth-client/auth-client-provider';
import { useMyId } from '@product/auth-client/use-current-user';
import { SESSION_EXTERNAL_USER_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import type { JSX } from '@solidjs/web';
import {
  createEffect,
  createSignal,
  onCleanup,
  type ParentProps,
  Show,
} from 'solid-js';

const PROFILE_ENSURER = deferredModule(() => import('./ensure-profile'));

export type ProfileBootstrapState =
  | 'settling'
  | 'ensured'
  | 'failed'
  | 'unmanaged';

const ProfileBootstrapContext = defineContext<{
  readonly stateFor: (id: string | null) => ProfileBootstrapState;
}>('ProfileBootstrap');

export function useProfileBootstrapState(): (
  id: string | null
) => ProfileBootstrapState {
  return ProfileBootstrapContext.useOptional()?.stateFor ?? (() => 'unmanaged');
}

function ProfileEntityBootstrap(props: {
  readonly onSettledId: (outcome: {
    readonly id: string;
    readonly ok: boolean;
  }) => void;
  readonly onBootstrapError?: ((error: Error) => void) | undefined;
}): JSX.Element {
  const myId = useMyId();
  const externalUserItem = createSecureStorageItemOptional(
    SESSION_EXTERNAL_USER_ID_KEY
  );
  const mutationClient = useMutationClient();
  const authClient = useAuthClientPort();
  const afterReveal = useAfterOpeningReveal();

  let mounted = true;
  onCleanup(() => {
    mounted = false;
  });

  createEffect(
    () => ({ id: myId(), externalId: externalUserItem.value() }),
    ({ id, externalId }) => {
      if (id.length === 0) return;
      const run = (): void => {
        if (!mounted) return;
        void PROFILE_ENSURER.load()
          .then(({ ProfileEnsurer }) => {
            if (!mounted) return;
            return new ProfileEnsurer(mutationClient, authClient).ensure(
              id,
              typeof externalId === 'string' ? externalId : null
            );
          })
          .then(
            () => {
              if (mounted) props.onSettledId({ id, ok: true });
            },
            (error: unknown) => {
              if (!mounted) return;
              props.onSettledId({ id, ok: false });
              const bootstrapError = new Error('Profile bootstrap failed', {
                cause: error,
              });
              if (props.onBootstrapError !== undefined) {
                props.onBootstrapError(bootstrapError);
                return;
              }
              throw bootstrapError;
            }
          );
      };
      if (afterReveal === null) run();
      else afterReveal(run);
    }
  );

  return null;
}

/**
 * Mounts {@link ProfileEntityBootstrap}. Responds to identity changes via
 * {@link useMyId}.
 */
export function ProfileProvider(
  props: ParentProps<{
    readonly onBootstrapError?: ((error: Error) => void) | undefined;
  }>
): JSX.Element {
  const dbReady = useLocalDbReady();
  const myId = useMyId();
  const [settled, setSettled] = createSignal<{
    readonly id: string;
    readonly ok: boolean;
  } | null>(null);
  const stateFor = (id: string | null): ProfileBootstrapState => {
    const activeId = myId();
    if (id === null || activeId.length === 0 || id !== activeId) {
      return 'settling';
    }
    const done = settled();
    if (done === null || done.id !== id) return 'settling';
    return done.ok ? 'ensured' : 'failed';
  };
  return (
    <ProfileBootstrapContext.Provider value={{ stateFor }}>
      <Show when={dbReady()}>
        <ProfileEntityBootstrap
          onSettledId={setSettled}
          onBootstrapError={props.onBootstrapError}
        />
      </Show>
      {props.children}
    </ProfileBootstrapContext.Provider>
  );
}

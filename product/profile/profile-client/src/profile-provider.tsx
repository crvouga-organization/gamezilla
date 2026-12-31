import { deferredModule } from '@platform/async-client/deferred-component';
import {
  startLater,
  tellOnce,
  untilItWorks,
} from '@platform/async-shared/until-it-works';
import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { createSecureStorageItemOptional } from '@platform/secure-storage-client/solid';
import { defineContext } from '@platform/solid-context-client/define-context';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useAfterOpeningReveal } from '@platform/ui-semantic-client/semantic-action';
import { useLocalDbReady } from '@product/app-env-client/local-db-ready-context';
import { useAuthClientPort } from '@product/auth-client/auth-client-provider';
import { useMyId } from '@product/auth-client/use-current-user';
import { SESSION_EXTERNAL_USER_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import type { JSX } from '@solidjs/web';
import { createSignal, type ParentProps, Show } from 'solid-js';

const PROFILE_ENSURER = deferredModule(() => import('./ensure-profile'));

export type ProfileBootstrapState =
  | 'settling'
  | 'ensured'
  | 'failed'
  | 'unmanaged';

const ProfileBootstrapContext = defineContext<{
  readonly stateFor: (id: string | null) => ProfileBootstrapState;
}>('ProfileBootstrap');

export function useHasProfileProvider(): boolean {
  return ProfileBootstrapContext.useOptional() !== undefined;
}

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
  const timers = useTimers();

  const ensure = async (
    id: string,
    externalId: string | null,
    isWanted: () => boolean
  ): Promise<void> => {
    const { ProfileEnsurer } = await PROFILE_ENSURER.load();
    if (!isWanted()) return;
    await new ProfileEnsurer(mutationClient, authClient).ensure(id, externalId);
  };
  const report = (cause: unknown): void => {
    const error = new Error('Profile bootstrap failed', { cause });
    if (props.onBootstrapError === undefined) throw error;
    props.onBootstrapError(error);
  };
  const ensureUntilItWorks = (
    id: string,
    externalId: string | null
  ): (() => void) => {
    const tell = tellOnce(report);
    return untilItWorks({
      timers,
      work: (isWanted) => ensure(id, externalId, isWanted),
      done: () => props.onSettledId({ id, ok: true }),
      failed: (error) => {
        props.onSettledId({ id, ok: false });
        tell(error);
      },
    });
  };

  createSteadyEffect(
    () => ({ id: myId(), externalId: externalUserItem.value() }),
    ({ id, externalId }) => {
      if (id.length === 0) return;
      const external = typeof externalId === 'string' ? externalId : null;
      return startLater(afterReveal, () => ensureUntilItWorks(id, external));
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

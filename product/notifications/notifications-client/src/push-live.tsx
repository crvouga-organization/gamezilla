import { untilItWorks } from '@platform/async-shared/until-it-works';
import { useClock, useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { PushPort } from '@platform/device-shared/push';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import type { QuerySubscriptionSpec } from '@platform/sync-engine-client/subscription-runtime';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import type { MutateResult } from '@platform/sync-engine-shared/mutations-types';
import type { QueryState } from '@platform/sync-engine-snapshots-client/query-state';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import {
  setPushQuietHours,
  turnOffPush,
  turnOnPush,
} from '@product/notifications-push-shared/push-mutations';
import {
  type PushSetupValue,
  pushSetup,
} from '@product/notifications-push-shared/push-setup-query';
import { useCan } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, onCleanup, Show, untrack } from 'solid-js';
import {
  createPushSwitch,
  type OfferedPush,
  type PushSwitch,
} from './push-switch';

type PublishPush = (push: PushSwitch | null) => void;

type Known = {
  readonly offered: OfferedPush | null;
  readonly upToDate: boolean;
};

function knownFrom(
  answer: QueryState<PushSetupValue>,
  openedAtMs: number
): Known {
  switch (answer.availability) {
    case 'available': {
      const { serverKey, ...device } = answer.value;
      return {
        offered: serverKey === null ? null : { serverKey, ...device },
        upToDate: answer.freshness.validatedAtMs >= openedAtMs,
      };
    }
    case 'reading':
    case 'not_downloaded':
    case 'denied':
      return { offered: null, upToDate: false };
  }
}

async function accepted(sending: Promise<MutateResult>): Promise<void> {
  const result = await sending;
  if (!result.ok)
    throw new Error(result.failures[0]?.message ?? 'The change was refused.');
}

function usePushSetupCheck(port: PushPort) {
  const sync = useSyncEngine();
  // Match the versioned result watched by createQuery, including its owner.
  const options = {
    version: pushSetup.version,
    asksAgain: true,
  } satisfies Pick<QuerySubscriptionSpec, 'version' | 'asksAgain'>;
  const check = () => sync.subscribeQuery(pushSetup.name, {}, options);
  // A recently cached address can expire while the app is closed. Wait for
  // sync to start before asking, without opening a live socket on app launch.
  createSteadyEffect(
    () => {
      const { connection, online } = sync.status();
      return online && (connection === 'syncing' || connection === 'connected');
    },
    (connected) => {
      if (connected && port.consent() === 'granted') return check().unsubscribe;
    }
  );
  return () => check().unsubscribe();
}

function LivePushSwitch(props: {
  readonly port: PushPort;
  readonly publish: PublishPush;
}): JSX.Element {
  const client = useMutationClient();
  const env = useOptionalClientEnv();
  const openedAtMs = Math.floor(useClock().now());
  const answer = createQuery(pushSetup, () => ({}));
  const known = createMemo(() => knownFrom(answer(), openedAtMs));
  const setup = () => known().offered;
  const port = untrack(() => props.port);
  const checkSetup = usePushSetupCheck(port);
  const device = createPushSwitch({
    port,
    setup,
    upToDate: () => known().upToDate,
    turnOn: async (address) => {
      await accepted(client.mutate(turnOnPush, address));
      // A renewal can be accepted as a no-op if the owner opted out.
      if (address.renewal) checkSetup();
    },
    turnOff: (everywhere) =>
      accepted(client.mutate(turnOffPush, { everywhere })),
  });
  const push: PushSwitch = {
    ...device,
    otherDevices: () => setup()?.otherDevices === true,
    quiet: {
      zone: () => setup()?.quietZone,
      change: (zone) => accepted(client.mutate(setPushQuietHours, { zone })),
    },
  };
  const stopLooking = env?.lifecycle.subscribe((event) => {
    if (event === 'foreground') void push.look().catch(() => undefined);
  });
  createSteadyEffect(
    () => setup() !== null,
    (offered) => {
      props.publish(offered ? push : null);
    }
  );
  onCleanup(() => {
    stopLooking?.();
    props.publish(null);
  });
  return null;
}

function OpenTappedPushes(props: { readonly port: PushPort }): JSX.Element {
  const router = useRouter();
  onCleanup(untrack(() => props.port).onOpened((path) => router.push(path)));
  return null;
}

export function PushLive(props: {
  readonly publish: PublishPush;
}): JSX.Element {
  const load = useOptionalClientEnv()?.push;
  const timers = useTimers();
  const canReceive = useCan(PERMISSION.notificationsReceive);
  const [port, setPort] = createSignal<PushPort | null>(null);
  if (load !== undefined)
    onCleanup(
      untilItWorks({
        timers,
        work: load,
        done: (found) => void setPort(found),
      })
    );
  return (
    <Show when={port()} keyed>
      {(found) => (
        <>
          <OpenTappedPushes port={found} />
          <Show when={canReceive()}>
            <LivePushSwitch port={found} publish={props.publish} />
          </Show>
        </>
      )}
    </Show>
  );
}

import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  Identity,
  type IdentityPurpose,
  type PortraitPurpose,
} from '@platform/ui-semantic-client/semantic-identity';
import { DeviceAvatar } from '@product/profile-client/device-avatar';
import { parseAvatarConfig } from '@product/profile-shared/avatar-config';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createMemo,
  createSignal,
  Show,
  untrack,
} from 'solid-js';

export type SpacePerson = {
  readonly id: string;
  readonly name: string;
  readonly avatarConfig: string | null;
  readonly bot: boolean;
};

/** A person's avatar; nothing when the person is not known yet. */
export function SpacePersonAvatar(props: {
  readonly person: SpacePerson | null;
  readonly purpose: PortraitPurpose;
}): JSX.Element {
  return (
    <Show when={props.person}>
      {(person) => (
        <DeviceAvatar
          avatarConfig={parseAvatarConfig(person().avatarConfig)}
          seedFallback={person().id}
          name={person().name}
          purpose={props.purpose}
        />
      )}
    </Show>
  );
}

export function SpacePersonName(props: {
  readonly person: SpacePerson | null;
  readonly purpose?: IdentityPurpose;
  readonly testId?: string | undefined;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={props.person}>
      {(person) => (
        <Identity
          name={person().name.trim() === '' ? t`Guest` : person().name}
          purpose={props.purpose}
          automationId={person().bot ? person().id : undefined}
          testId={props.testId}
        />
      )}
    </Show>
  );
}

function folded(value: string) {
  return value.trim().normalize('NFC').toLowerCase();
}

export function usePlayerSearch<T>(
  listed: Accessor<readonly T[]>,
  name: (player: T) => string,
  count: Accessor<number>
) {
  const [query, setQuery] = createSignal<string>();
  const searchable = () => count() >= 5 || query() !== undefined;
  const results = createMemo(() => {
    const needle = folded(query() ?? '').replace(/^@/, '');
    if (!needle) return listed();
    return listed().filter((person) => folded(name(person)).includes(needle));
  });
  createSteadyEffect(
    () => [listed(), count()],
    () => {
      if (untrack(() => count() < 5 && results().length === 0))
        setQuery(undefined);
    }
  );
  return { query, setQuery, searchable, results };
}

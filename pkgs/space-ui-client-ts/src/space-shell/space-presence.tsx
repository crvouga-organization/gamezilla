import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { BarAction } from '@pkgs/ui-root-client-ts/app-bar';
import { Avatar, avatarInitials } from '@pkgs/ui-root-client-ts/avatar';
import { AvatarGroup } from '@pkgs/ui-root-client-ts/avatar-group';
import { MonitorIcon } from '@pkgs/ui-root-client-ts/icons';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';
import { type SpacePerson, useSpacePersonWords } from '../space-types';
import styles from './space-shell.module.css';

/** Only connected people belong here. Seats and bots are part of the game. */
export function SpacePresence(props: {
  people: readonly SpacePerson[];
  onPress: (() => void) | undefined;
  testId: string | undefined;
  fallback: JSX.Element;
}): JSX.Element {
  const { t } = useLingui();
  const words = useSpacePersonWords();
  const connected = createMemo(() =>
    props.people.filter((person) => person.kind === 'person')
  );
  const others = createMemo(() => connected().filter((person) => !person.you));
  const devices = createMemo(() =>
    connected().reduce((sum, person) => sum + (person.deviceCount ?? 1), 0)
  );
  const multiple = () => devices() > connected().length;
  const description = createMemo(() =>
    connected()
      .map((person) => {
        const count = person.deviceCount ?? 1;
        return [
          words.name(person) || words.role(person),
          person.status ? words.status(person.status) : '',
          count > 1 ? t`${count} devices` : '',
        ]
          .filter(Boolean)
          .join(' · ');
      })
      .join(', ')
  );
  return (
    <Show
      when={props.onPress && (others().length > 0 || multiple())}
      fallback={props.fallback}
    >
      <BarAction
        label={t`People in this space`}
        description={description()}
        title={description()}
        dataSet={{
          action: 'people',
          component: 'SpacePresence',
          ...(props.testId ? { testid: props.testId } : {}),
        }}
        onPress={() => props.onPress?.()}
      >
        <Show when={others().length > 0}>
          <span class={styles['faces']} aria-hidden="true">
            <AvatarGroup size="sm" total={others().length}>
              <For each={others().slice(0, 2)}>
                {(person) => (
                  <Avatar
                    size="sm"
                    kind="person"
                    initials={avatarInitials(person.name) || undefined}
                    tintKey={person.id}
                    uri={person.uri}
                    svg={person.svg}
                  />
                )}
              </For>
            </AvatarGroup>
          </span>
          <Show when={others().length > 1}>
            <span class={styles['presenceCount']} aria-hidden="true">
              {others().length}
            </span>
          </Show>
        </Show>
        <Show when={multiple()}>
          <span class={styles['devices']} aria-hidden="true">
            <MonitorIcon size="sm" color="textSecondary" />
            {devices()}
          </span>
        </Show>
      </BarAction>
    </Show>
  );
}

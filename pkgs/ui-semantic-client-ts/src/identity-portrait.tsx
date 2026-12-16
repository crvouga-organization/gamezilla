import { Avatar, avatarInitials } from '@pkgs/ui-root-client-ts/avatar';
import { AvatarGroup } from '@pkgs/ui-root-client-ts/avatar-group';
import { ShuffleIcon } from '@pkgs/ui-root-client-ts/icons-opening';
import type { JSX } from '@solidjs/web';
import { createMemo, For } from 'solid-js';
import {
  type Audience,
  type PortraitPurpose,
  peoplePolicy,
  portraitPolicy,
} from './content-policy';

export type { PortraitPurpose };

type PortraitProps = { purpose: PortraitPurpose } & (
  | {
      subject: 'person';
      name?: string | null | undefined;
      id?: string | undefined;
    }
  | { subject: 'artwork'; artwork: (resolution: number) => string | undefined }
  | { subject: 'unassigned' | 'self' | 'guest' | 'bot' | 'vacancy' }
  | { subject: 'random'; purpose: 'variantChoice' }
);

function portraitKind(subject: PortraitProps['subject']) {
  switch (subject) {
    case 'bot':
      return 'bot';
    case 'guest':
      return 'guest';
    case 'vacancy':
      return 'emptySeat';
    default:
      return 'person';
  }
}

function letters(props: PortraitProps) {
  if (props.subject !== 'person') return undefined;
  const value = avatarInitials(props.name ?? '');
  return value.length > 0 ? value : undefined;
}

export function portraitArtwork(
  purpose: PortraitPurpose,
  draw: (resolution: number) => string | undefined
) {
  return draw(portraitPolicy(purpose) === 'xs' ? 48 : 96);
}

export function Portrait(props: PortraitProps): JSX.Element {
  const artwork = createMemo(() =>
    props.subject === 'artwork'
      ? portraitArtwork(props.purpose, props.artwork)
      : undefined
  );
  return (
    <Avatar
      kind={portraitKind(props.subject)}
      size={portraitPolicy(props.purpose)}
      you={props.subject === 'self'}
      initials={letters(props)}
      tintKey={props.subject === 'person' ? props.id : undefined}
      background={props.subject === 'artwork' ? 'surface' : undefined}
      ring={
        props.subject === 'random' || props.subject === 'unassigned'
          ? false
          : undefined
      }
      icon={props.subject === 'random' ? ShuffleIcon : undefined}
      svg={artwork()}
    />
  );
}

export function People<T>(props: {
  audience: Audience;
  people: readonly T[];
  member: (
    person: T,
    purpose: PortraitPurpose,
    index: () => number
  ) => JSX.Element;
}): JSX.Element {
  const policy = () => peoplePolicy(props.audience);
  const visible = createMemo(() => props.people.slice(0, policy().limit));
  return (
    <AvatarGroup
      size={portraitPolicy(policy().purpose)}
      maxVisible={policy().limit}
      total={props.people.length}
      ringColor="surface"
    >
      <For each={visible()}>
        {(person, index) => props.member(person, policy().purpose, index)}
      </For>
    </AvatarGroup>
  );
}

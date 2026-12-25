import { Trans } from '@platform/lingui-solid-client/macro';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import {
  Portrait,
  type PortraitPurpose,
} from '@platform/ui-semantic-client/semantic-identity';

import type { JSX } from '@solidjs/web';
import { createMemo, Match, Switch } from 'solid-js';
import type { FrameHolder, FramePeople } from './game-frame-view-types';
import { botName } from './game-session-bot-name';

/** A person known by id: the live username, else the plain name. */
export function FramePersonName(props: {
  readonly person: string;
  readonly plainName: string;
  readonly people?: FramePeople | undefined;
  readonly player?: boolean | undefined;
}): JSX.Element {
  const plain = (): JSX.Element =>
    props.player === true ? (
      <Phrase purpose="instruction">{props.plainName}</Phrase>
    ) : (
      props.plainName
    );
  return <>{props.people?.name?.(props.person, props.player) ?? plain()}</>;
}

/** A person's picture: the live one, else their initials. */
export function FramePersonAvatar(props: {
  readonly person: string;
  readonly plainName: string;
  readonly purpose: PortraitPurpose;
  readonly people?: FramePeople | undefined;
}): JSX.Element {
  const person = createMemo(() => props.person);
  return (
    <>
      {props.people?.avatar?.(person(), props.purpose) ?? (
        <Portrait
          purpose={props.purpose}
          subject="person"
          name={props.plainName}
        />
      )}
    </>
  );
}

const personOf = (holder: FrameHolder): string =>
  'person' in holder ? holder.person : '';

/**
 * Whoever holds a seat, as the seat's name reads. An invited person reads
 * as their name; the seat's own tag says the invitation is not answered.
 */
export function FrameHolderName(props: {
  readonly holder: FrameHolder;
  readonly plainName: string;
  readonly people?: FramePeople | undefined;
}): JSX.Element {
  const person = (): JSX.Element => (
    <FramePersonName
      person={personOf(props.holder)}
      plainName={props.plainName}
      people={props.people}
    />
  );
  return (
    <Switch fallback={<Trans>Closed seat</Trans>}>
      <Match when={props.holder.kind === 'person'}>{person()}</Match>
      <Match when={props.holder.kind === 'invitation'}>{person()}</Match>
      <Match when={props.holder.kind === 'bot'}>
        {botName(props.holder.kind === 'bot' ? props.holder.level : undefined)}
      </Match>
      <Match when={props.holder.kind === 'local'}>
        <Trans>Player on this device</Trans>
      </Match>
      <Match when={props.holder.kind === 'open'}>
        <Trans>Open seat</Trans>
      </Match>
    </Switch>
  );
}

/**
 * The seat's picture. While the game is set up (`setup`) an invited person,
 * a guest on this device and an open seat have their own; once it is
 * played only a person and a bot do.
 */
export function FrameHolderAvatar(props: {
  readonly holder: FrameHolder;
  readonly plainName: string;
  readonly purpose: PortraitPurpose;
  readonly setup?: boolean | undefined;
  readonly people?: FramePeople | undefined;
}): JSX.Element {
  const kind = () => props.holder.kind;
  return (
    <Switch fallback={<Portrait purpose={props.purpose} subject="person" />}>
      <Match
        when={
          kind() === 'person' ||
          (props.setup === true && kind() === 'invitation')
        }
      >
        <FramePersonAvatar
          person={personOf(props.holder)}
          plainName={props.plainName}
          purpose={props.purpose}
          people={props.people}
        />
      </Match>
      <Match when={kind() === 'bot'}>
        <Portrait purpose={props.purpose} subject="bot" />
      </Match>
      <Match when={props.setup === true && kind() === 'local'}>
        <Portrait purpose={props.purpose} subject="guest" />
      </Match>
      <Match when={props.setup === true && kind() === 'open'}>
        <Portrait purpose={props.purpose} subject="vacancy" />
      </Match>
    </Switch>
  );
}

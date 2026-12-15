import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { NameText } from '@pkgs/ui-root-client-ts/name-text';
import { Activate } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { People } from '@pkgs/ui-semantic-client-ts/semantic-identity';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import {
  DeferredSpaceCardActionsMenu,
  DeferredSpaceCardFacts,
  hasSpaceCardFacts,
} from './space-card-details';
import type {
  Listing,
  SpaceAccess,
  SpaceCardData,
  SpacePerson,
} from './space-card-types';
import { SpaceCardMark } from './subject';
export function spaceCardOthers(space: SpaceCardData): readonly SpacePerson[] {
  return space.viewerId === undefined
    ? space.guests
    : space.guests.filter((guest) => guest.id !== space.viewerId);
}

/**
 * Who hosts the space: "Hosted by you", or the host's name. `oneLine` is
 * for a one-line clamp: the name is plain words, so the line ends in an
 * ellipsis instead of breaking at the name's `_`, `.` or `-`.
 */
export function SpaceHostPhrase(props: {
  readonly space: SpaceCardData;
  readonly oneLine?: boolean | undefined;
}): JSX.Element {
  return (
    <Show
      when={!props.space.hostedByViewer}
      fallback={<Trans>Hosted by you</Trans>}
    >
      <Show when={props.space.host} keyed>
        {(host) => {
          const hostName =
            props.oneLine === true ? host.name : <NameText name={host.name} />;
          return (
            <Show
              when={host.name.trim() !== ''}
              fallback={<Trans>Hosted by a guest</Trans>}
            >
              <Trans>Hosted by {hostName}</Trans>
            </Show>
          );
        }}
      </Show>
    </Show>
  );
}

export function spaceCardKnowsWhoIsHere(space: SpaceCardData): boolean {
  return space.hostHere || spaceCardOthers(space).length > 0;
}

/**
 * Who else is in the space, in words that never break mid-list: "No one
 * else here", one or two names, or the first name and how many others
 * ("avery and 6 others"). A long name ends the line in an ellipsis; the
 * count is part of the sentence, never a separate "+5 more".
 */
export function SpaceGuestsPhrase(props: {
  readonly guests: readonly SpacePerson[];
}): JSX.Element {
  const { t } = useLingui();
  const nameOf = (person: SpacePerson | undefined): string =>
    person === undefined || person.name.trim() === '' ? t`Guest` : person.name;
  const others = (): number => Math.max(0, props.guests.length - 1);
  return (
    <Switch fallback={<Trans>No one else here</Trans>}>
      <Match when={props.guests.length === 1}>{nameOf(props.guests[0])}</Match>
      <Match when={props.guests.length === 2}>
        <Trans>
          {nameOf(props.guests[0])} and {nameOf(props.guests[1])}
        </Trans>
      </Match>
      <Match when={props.guests.length > 2}>
        <Trans>
          {nameOf(props.guests[0])} and {others()} others
        </Trans>
      </Match>
    </Switch>
  );
}

function SpaceCardGuests(props: Listing): JSX.Element {
  const others = (): readonly SpacePerson[] => spaceCardOthers(props.space);
  return (
    <Switch>
      <Match when={others().length > 0}>
        <People
          audience="space-summary"
          people={others()}
          member={(person, purpose) => props.directory.member(person, purpose)}
        />
      </Match>
      <Match when={props.space.hostHere}>
        <Narrative purpose="byline">
          <Trans>No one else here</Trans>
        </Narrative>
      </Match>
    </Switch>
  );
}

function SpaceCardMetaLine(props: Listing): JSX.Element {
  return (
    <Section purpose="guests">
      <Section purpose="name">
        <Narrative purpose="byline">
          <SpaceHostPhrase space={props.space} oneLine />
        </Narrative>
      </Section>
      <SpaceCardGuests directory={props.directory} space={props.space} />
    </Section>
  );
}

/**
 * The card's trailing word for what a press does: it names the card's one
 * action. The whole card is the control, so this is a label,
 * not a second button.
 */
export function SpaceCardActionLabel(props: {
  readonly action: SpaceAccess;
}): JSX.Element {
  return (
    <Phrase purpose="item" meaning="active">
      <Show when={props.action === 'open'} fallback={<Trans>Join</Trans>}>
        <Trans>Open</Trans>
      </Show>
    </Phrase>
  );
}

export function useSpaceCardLabel(props: Listing): () => string {
  const { t } = useLingui();
  return () => {
    const action = props.directory.access(props.space);
    if (action === 'open') return t`Open space ${props.space.title}`;
    return t`Join space ${props.space.title}`;
  };
}

export function SpaceCardView(props: Listing): JSX.Element {
  const label = useSpaceCardLabel(props);

  return (
    <Section purpose="resourceLink">
      <Activate
        intent="visit-space"
        testId={props.directory.identify(props.space)}
        run={() => props.directory.onOpenSpace(props.space.spaceId)}
        name={label()}
      >
        <Section
          purpose="resourceIdentity"
          testId={props.directory.recordId(props.space.spaceId)}
        >
          <SpaceCardMark space={props.space} size="md" />
          <Section purpose="details">
            <Section purpose="accessory">
              <Section purpose="name">
                <Phrase purpose="listing">{props.space.title}</Phrase>
              </Section>
              <Section purpose="action">
                <SpaceCardActionLabel
                  action={props.directory.access(props.space)}
                />
              </Section>
            </Section>
            <Show when={!props.space.stopped || !props.space.hostedByViewer}>
              <SpaceCardMetaLine
                directory={props.directory}
                space={props.space}
              />
            </Show>
            <Show when={hasSpaceCardFacts(props.space)}>
              <DeferredSpaceCardFacts space={props.space} />
            </Show>
          </Section>
        </Section>
      </Activate>
      <Show when={props.directory.cardActions !== undefined}>
        <DeferredSpaceCardActionsMenu
          space={props.space}
          actions={props.directory.cardActions}
        />
      </Show>
    </Section>
  );
}

export function InvitationHost(props: { space: SpaceCardData }) {
  return <SpaceHostPhrase space={props.space} />;
}

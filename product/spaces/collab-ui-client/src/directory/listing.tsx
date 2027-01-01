import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { NameText } from '@platform/ui-client/name-text';
import { Activate } from '@platform/ui-semantic-client/semantic-action';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { People } from '@platform/ui-semantic-client/semantic-identity';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import {
  DeferredSpaceCardActionsMenu,
  SpaceCardGame,
  SpaceCardStarted,
} from './space-card-details';
import {
  type Listing,
  nonEmptyCardFact,
  type SpaceAccess,
  type SpaceCardData,
  type SpacePerson,
} from './space-card-types';
import { SpaceCardMark } from './subject';
export function spaceCardOthers(space: SpaceCardData): readonly SpacePerson[] {
  return space.viewerId === undefined
    ? space.guests
    : space.guests.filter((guest) => guest.id !== space.viewerId);
}

function SpaceHostPhrase(props: {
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

function spaceCardKnowsWhoIsHere(space: SpaceCardData): boolean {
  return space.hostHere || spaceCardOthers(space).length > 0;
}

function SpaceGuestsPhrase(props: {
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

function namesHost(space: SpaceCardData): boolean {
  return !space.hostedByViewer && space.host !== null;
}

function spaceCardHasContext(space: SpaceCardData): boolean {
  return namesHost(space) || nonEmptyCardFact(space.gameTitle) !== null;
}

function SpaceCardContext(props: {
  readonly space: SpaceCardData;
}): JSX.Element {
  const playing = (): boolean =>
    nonEmptyCardFact(props.space.gameTitle) !== null;
  return (
    <Section purpose="name">
      <Narrative purpose="byline">
        <Show when={namesHost(props.space)}>
          <SpaceHostPhrase space={props.space} oneLine />
          <Show when={playing()}>{' · '}</Show>
        </Show>
        <SpaceCardGame space={props.space} />
      </Narrative>
    </Section>
  );
}

function spaceCardHasPresence(space: SpaceCardData): boolean {
  return (
    space.localOnly === true ||
    spaceCardKnowsWhoIsHere(space) ||
    nonEmptyCardFact(space.startedAt) !== null
  );
}

type Card = Listing & {
  /**
   * A desktop card has room to name who is there beside their faces and
   * wears a larger mark; a phone row keeps to the faces.
   */
  readonly roomy?: boolean | undefined;
};

function SpaceCardFaces(props: Listing): JSX.Element {
  return (
    <People
      audience="space-summary"
      people={spaceCardOthers(props.space)}
      member={(person, purpose) => props.directory.member(person, purpose)}
    />
  );
}

function SpaceCardGuests(props: Card): JSX.Element {
  const others = (): readonly SpacePerson[] => spaceCardOthers(props.space);
  return (
    <Show
      when={props.roomy === true}
      fallback={
        <Switch>
          <Match when={others().length > 0}>
            <SpaceCardFaces directory={props.directory} space={props.space} />
          </Match>
          <Match when={props.space.hostHere}>
            <Narrative purpose="byline">
              <Trans>No one else here</Trans>
            </Narrative>
          </Match>
        </Switch>
      }
    >
      <Show when={spaceCardKnowsWhoIsHere(props.space)}>
        <Section purpose="heading">
          <Show when={others().length > 0}>
            <SpaceCardFaces directory={props.directory} space={props.space} />
          </Show>
          <Section purpose="name">
            <Narrative purpose="byline">
              <SpaceGuestsPhrase guests={others()} />
            </Narrative>
          </Section>
        </Section>
      </Show>
    </Show>
  );
}

function SpaceCardPresenceLine(props: Card): JSX.Element {
  const wordsFillTheLine = (): boolean =>
    props.roomy !== true &&
    (props.space.localOnly === true ||
      (props.space.hostHere && spaceCardOthers(props.space).length === 0));
  return (
    <Show when={spaceCardHasPresence(props.space)}>
      <Section purpose="guests">
        <Show
          when={props.space.localOnly}
          fallback={
            <SpaceCardGuests
              directory={props.directory}
              space={props.space}
              roomy={props.roomy}
            />
          }
        >
          <Narrative purpose="byline">
            <Trans>On this device only</Trans>
          </Narrative>
        </Show>
        <Show when={!wordsFillTheLine()}>
          <SpaceCardStarted space={props.space} />
        </Show>
      </Section>
    </Show>
  );
}

function SpaceCardActionLabel(props: {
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

function useSpaceCardLabel(props: Listing): () => string {
  const { t } = useLingui();
  return () => {
    const action = props.directory.access(props.space);
    if (action === 'open') return t`Open space ${props.space.title}`;
    return t`Join space ${props.space.title}`;
  };
}

/**
 * A space in the lobby, the same on a phone row and a desktop card: its
 * mark, its name with the word for what pressing it does, whose it is and
 * what is being played ("Hosted by sam · Connect Four"), then who is there
 * and since when. Everything but the "more" menu is one control that goes
 * into the space, so the trailing word is a label, not a second button.
 *
 * A space the viewer hosts never says "Hosted by you": it already sits
 * under the lobby's "Hosting" heading. A long host name ends its line in an
 * ellipsis and the faces keep theirs. A phone row has no room for both "No
 * one else here" and the start time, so there the words stand alone and
 * the row stays three lines.
 */
export function SpaceCardView(props: Card): JSX.Element {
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
          <SpaceCardMark
            space={props.space}
            size={props.roomy === true ? 'lg' : 'md'}
          />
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
            <Show when={spaceCardHasContext(props.space)}>
              <SpaceCardContext space={props.space} />
            </Show>
            <SpaceCardPresenceLine
              directory={props.directory}
              space={props.space}
              roomy={props.roomy}
            />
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

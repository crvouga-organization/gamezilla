import { Activate } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { People } from '@pkgs/ui-semantic-client-ts/semantic-identity';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import {
  SpaceCardActionLabel,
  SpaceGuestsPhrase,
  SpaceHostPhrase,
  spaceCardKnowsWhoIsHere,
  spaceCardOthers,
  useSpaceCardLabel,
} from './listing';
import {
  DeferredSpaceCardActionsBar,
  DeferredSpaceCardFacts,
  hasSpaceCardFacts,
} from './space-card-details';
import type { Listing } from './space-card-types';
import { SpaceCardMark } from './subject';

function SpaceTileGuests(props: Listing): JSX.Element {
  return (
    <Show when={spaceCardKnowsWhoIsHere(props.space)}>
      <Section purpose="heading">
        <Show when={spaceCardOthers(props.space).length > 0}>
          <People
            audience="space-discovery"
            people={spaceCardOthers(props.space)}
            member={(person, purpose) =>
              props.directory.member(person, purpose)
            }
          />
        </Show>
        <Section purpose="body">
          <Narrative purpose="summary">
            <SpaceGuestsPhrase guests={spaceCardOthers(props.space)} />
          </Narrative>
        </Section>
      </Section>
    </Show>
  );
}

function SpaceTileHost(props: Listing): JSX.Element {
  return (
    <Section purpose="attribute">
      <Show when={!props.space.hostedByViewer && props.space.host} keyed>
        {(host) => props.directory.member(host, 'host')}
      </Show>
      <Section purpose="name">
        <Narrative purpose="byline">
          <SpaceHostPhrase space={props.space} oneLine />
        </Narrative>
      </Section>
    </Section>
  );
}

/**
 * A space as a desktop card in the lobby's grid: the row's anatomy (the
 * space's mark, name with what pressing it does, who hosts it) with room
 * for the faces of who else is in it. The whole card is the control. Cards
 * in a row share one height: each header sits at the card's top edge and
 * the guests line at its bottom, so a long name in one card never shifts
 * its neighbours' headers or footers.
 */
export function SpaceCardTileView(props: Listing) {
  const label = useSpaceCardLabel(props);
  return (
    <Section purpose="resource">
      <Section purpose="workspace">
        <Activate
          intent="open-space"
          testId={props.directory.identify(props.space)}
          run={() => props.directory.onOpenSpace(props.space.spaceId)}
          name={label()}
        >
          <Section
            purpose="resourceSummary"
            testId={props.directory.recordId(props.space.spaceId)}
          >
            <Section purpose="subject">
              <SpaceCardMark space={props.space} size="lg" />
              <Section purpose="details">
                <Phrase purpose="listing">{props.space.title}</Phrase>
                <Show
                  when={!props.space.stopped || !props.space.hostedByViewer}
                >
                  <SpaceTileHost
                    directory={props.directory}
                    space={props.space}
                  />
                </Show>
              </Section>
              <Section purpose="action">
                <SpaceCardActionLabel
                  action={props.directory.access(props.space)}
                />
              </Section>
            </Section>
            <Show when={hasSpaceCardFacts(props.space)}>
              <DeferredSpaceCardFacts space={props.space} />
            </Show>
            <SpaceTileGuests directory={props.directory} space={props.space} />
          </Section>
        </Activate>
        <Show when={props.directory.cardActions !== undefined}>
          <DeferredSpaceCardActionsBar
            space={props.space}
            actions={props.directory.cardActions}
          />
        </Show>
      </Section>
    </Section>
  );
}

import { Plural, Trans } from '@platform/lingui-solid-client/macro';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Emblem } from '@platform/ui-semantic-client/semantic-identity';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { SpaceHostNameText } from './space-host-name-text';
import { useOpenSpacePeople } from './use-open-space-presence';

export type MiniplayerSpaceSummaryProps = {
  spaceId: string;
  title: string;
};

export type MiniplayerSpaceSummaryViewProps = {
  readonly spaceId: string;
  readonly title: string;
  /** The inline host identity, including any automation badge. */
  readonly host: JSX.Element;
  /** How many people are there; `null` while this device cannot tell. */
  readonly peopleCount: number | null;
};

/**
 * One live space at a glance inside the miniplayer and its sheet: the
 * space's own mark, its title, then "Hosted by <name>" and "3 people here":
 * who hosts it and how many people its People list counts. A device that is not in touch
 * with the space (a guest who stepped out of it) gives no number.
 */
export function MiniplayerSpaceSummaryView(
  props: MiniplayerSpaceSummaryViewProps
): JSX.Element {
  return (
    <Section purpose="sessionTitle">
      <Emblem subject="space" spaceId={props.spaceId} title={props.title} />
      <Section purpose="workspace">
        <Phrase purpose="listing">{props.title}</Phrase>
        <Narrative purpose="annotation">
          <Trans comment="Followed by the host's name">Hosted by</Trans>{' '}
          {props.host}
        </Narrative>
        <Show when={props.peopleCount !== null && props.peopleCount > 0}>
          <Narrative purpose="byline">
            <Plural
              value={props.peopleCount ?? 0}
              one="# person here"
              other="# people here"
            />
          </Narrative>
        </Show>
      </Section>
    </Section>
  );
}

/** {@link MiniplayerSpaceSummaryView} for a synced space. */
export function MiniplayerSpaceSummary(
  props: MiniplayerSpaceSummaryProps
): JSX.Element {
  const presence = useOpenSpacePeople(() => props.spaceId);
  return (
    <MiniplayerSpaceSummaryView
      spaceId={props.spaceId}
      title={props.title}
      host={<SpaceHostNameText spaceId={props.spaceId} />}
      peopleCount={presence.isLoading() ? null : presence.people().length}
    />
  );
}

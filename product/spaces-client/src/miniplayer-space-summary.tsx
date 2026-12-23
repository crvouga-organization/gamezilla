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
import { useSpaceDisplayTitle } from './use-space-display-title';

export type MiniplayerSpaceSummaryProps = {
  spaceId: string;
};

export type MiniplayerSpaceSummaryViewProps = {
  readonly spaceId: string;
  readonly title: string;
  /** Who hosts it, as one caption line. */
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
        <Phrase purpose="item">{props.title}</Phrase>
        <Section purpose="heading">
          <Section purpose="name">
            <Section purpose="attribute">
              <Narrative purpose="byline">
                <Trans comment="Followed by the host's name">Hosted by</Trans>
              </Narrative>
              {props.host}
            </Section>
          </Section>
          <Show when={props.peopleCount !== null && props.peopleCount > 0}>
            <Section purpose="unit">
              <Narrative purpose="byline">
                <Plural
                  value={props.peopleCount ?? 0}
                  one="# person here"
                  other="# people here"
                />
              </Narrative>
            </Section>
          </Show>
        </Section>
      </Section>
    </Section>
  );
}

/** {@link MiniplayerSpaceSummaryView} for a synced space. */
export function MiniplayerSpaceSummary(
  props: MiniplayerSpaceSummaryProps
): JSX.Element {
  const presence = useOpenSpacePeople(() => props.spaceId);
  const title = useSpaceDisplayTitle(() => props.spaceId);
  return (
    <MiniplayerSpaceSummaryView
      spaceId={props.spaceId}
      title={title()}
      host={<SpaceHostNameText spaceId={props.spaceId} />}
      peopleCount={presence.isLoading() ? null : presence.people().length}
    />
  );
}

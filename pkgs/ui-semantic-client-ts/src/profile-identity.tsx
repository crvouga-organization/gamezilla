import { AvatarHero } from '@pkgs/ui-root-client-ts/avatar-hero';
import {
  HighlightedText,
  rangesOfMatch,
} from '@pkgs/ui-root-client-ts/highlighted-text';
import { SquarePenIcon } from '@pkgs/ui-root-client-ts/icons';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { portraitPolicy } from './content-policy';
import { Activate } from './semantic-action';
import { Section } from './semantic-section';

/** Preview the portrait currently being considered. */
export function PortraitPreview(props: { children: JSX.Element }): JSX.Element {
  return (
    <AvatarHero size={portraitPolicy('editor')}>{props.children}</AvatarHero>
  );
}

import { Layer } from '@pkgs/ui-root-client-ts/layer';

/** Identify whose portrait will change and provide the action that starts editing. */
export function EditPortrait(props: {
  name: string;
  onChange: () => void;
  children: JSX.Element;
  testId?: string;
}) {
  return (
    <Activate
      intent="edit-avatar"
      run={() => props.onChange()}
      name={props.name}
      testId={props.testId}
    >
      <Section purpose="unit">
        {props.children}
        <Layer inset="parent" align="end" justify="end" passThrough aria-hidden>
          <Section purpose="edit">
            <SquarePenIcon size="sm" />
          </Section>
        </Layer>
      </Section>
    </Activate>
  );
}

/** A person's name as a list row title, the typed part of it emphasised. */
export function MatchedParticipant(props: {
  readonly label: string;
  readonly query: string | undefined;
}): JSX.Element {
  const ranges = createMemo(() =>
    rangesOfMatch(props.label, props.query ?? '')
  );
  return (
    <Show when={ranges().length > 0} fallback={props.label}>
      <HighlightedText
        text={props.label}
        ranges={ranges()}
        variant="rowTitle"
        boldVariant="label"
        numberOfLines={1}
      />
    </Show>
  );
}

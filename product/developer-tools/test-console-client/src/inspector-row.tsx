import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import {
  Section,
  Supplementary,
} from '@platform/ui-semantic-client/semantic-section';

import type { JSX } from '@solidjs/web';

export function InspectorRow(props: {
  readonly label: string;
  readonly leading?: JSX.Element;
  readonly trailing?: JSX.Element;
  readonly secondary?: boolean;
}): JSX.Element {
  return (
    <Supplementary subject="attribute">
      <Section purpose="property">
        {props.leading}
        <Section purpose="propertyName">
          <Narrative
            purpose="command"
            meaning={props.secondary === true ? 'inactive' : undefined}
          >
            {props.label}
          </Narrative>
        </Section>
        {props.trailing}
      </Section>
    </Supplementary>
  );
}

export function InspectorSection(props: {
  readonly title: string;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <Section purpose="sequence">
      <Narrative purpose="detail">{props.title}</Narrative>
      <Section purpose="unit">{props.children}</Section>
    </Section>
  );
}

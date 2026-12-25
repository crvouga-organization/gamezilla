import type { MessageDescriptor } from '@lingui/core';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Destination,
  Heading,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';
import { For } from 'solid-js';
import { PRIVACY_DATE } from './privacy-policy';
import { TERMS_DATE } from './terms-of-service';

export type LegalScreenViewProps = {
  readonly document: 'privacy' | 'terms';
  readonly sections: readonly {
    readonly heading: MessageDescriptor;
    readonly paragraphs: readonly MessageDescriptor[];
  }[];
  readonly contact: string;
};

/**
 * The legal screen, presentational: one legal document as
 * titled sections, with a way to contact the team about it.
 */
export function LegalScreenView(props: LegalScreenViewProps): JSX.Element {
  const { t, i18n } = useLingui();
  const title = () =>
    props.document === 'privacy' ? t`Privacy Policy` : t`Terms of Service`;
  return (
    <Page
      purpose="document"
      route={props.document}
      trail={[
        { name: t`Profile`, href: '/profile' },
        { name: t`Settings`, href: '/more' },
        { name: t`About`, href: '/more/about' },
        { name: title() },
      ]}
      dataSet={{ testid: `legal-${props.document}` }}
    >
      <Section purpose="directory">
        <Narrative purpose="explanation">
          {i18n()._(props.document === 'privacy' ? PRIVACY_DATE : TERMS_DATE)}
        </Narrative>
        <For each={props.sections}>
          {(section) => (
            <Section purpose="description">
              <Heading purpose="topic">{i18n()._(section.heading)}</Heading>
              <For each={section.paragraphs}>
                {(paragraph) => (
                  <Narrative purpose="body">{i18n()._(paragraph)}</Narrative>
                )}
              </For>
            </Section>
          )}
        </For>
        <LegalContact contact={props.contact} document={props.document} />
      </Section>
    </Page>
  );
}

function LegalContact(
  props: Pick<LegalScreenViewProps, 'contact' | 'document'>
): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="description">
      <Heading purpose="topic">
        <Trans>Contact</Trans>
      </Heading>
      <Narrative purpose="body">
        <Trans>
          For privacy, legal or account concerns, use this published contact:
        </Trans>
      </Narrative>
      <Destination purpose="reference" href={props.contact}>
        {props.contact.replace(/^mailto:/, '')}
      </Destination>
      <Destination
        purpose="reference"
        href={props.document === 'privacy' ? '/terms' : '/privacy'}
      >
        {props.document === 'privacy' ? t`Terms of Service` : t`Privacy Policy`}
      </Destination>
      <Destination purpose="reference" href="/more/account">
        <Trans>Open Account</Trans>
      </Destination>
    </Section>
  );
}

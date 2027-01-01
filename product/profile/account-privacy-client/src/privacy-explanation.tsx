import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Alert } from '@platform/ui-semantic-client/semantic-state';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

export type LegalObligation = {
  readonly purpose: string;
  readonly endCondition: string | null;
};

function Consequence(props: {
  readonly outcome: JSX.Element;
  readonly children?: JSX.Element;
}): JSX.Element {
  return (
    <Section purpose="sequence">
      <Narrative purpose="label">{props.outcome}</Narrative>
      <Show when={props.children}>
        <Narrative purpose="explanation">{props.children}</Narrative>
      </Show>
    </Section>
  );
}

function Consequences(props: {
  readonly children: JSX.Element;
  readonly testId?: string;
}): JSX.Element {
  return (
    <Section purpose="report" testId={props.testId}>
      <Section purpose="article">{props.children}</Section>
    </Section>
  );
}

function DeletionChanges(props: {
  readonly onNavigate: (href: string) => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Collection scope="directory" title={<Trans>What deletion changes</Trans>}>
      <Consequences>
        <Consequence outcome={<Trans>It cannot be undone</Trans>}>
          <Trans>
            Account deletion is permanent. Signing in later starts a new
            account.
          </Trans>
        </Consequence>
        <Consequence outcome={<Trans>You are signed out everywhere</Trans>}>
          <Trans>
            Every device will be signed out, including offline devices when they
            reconnect.
          </Trans>
        </Consequence>
        <Consequence outcome={<Trans>Your data is erased</Trans>}>
          <Trans>
            Your profile, friends, progress and preferences will be erased
            within 30 days. You can take a personal-data export before deleting
            the account.
          </Trans>
        </Consequence>
      </Consequences>
      <Entry
        behavior="visit"
        topic="exportData"
        title={t`Export your data first`}
        href="/profile/privacy?task=export"
        navigate={props.onNavigate}
        dataSet={{ testid: 'privacy-export-first' }}
      />
    </Collection>
  );
}

function SpacesAndPayments(): JSX.Element {
  return (
    <Collection
      scope="directory"
      title={<Trans>Spaces and subscription payments</Trans>}
    >
      <Consequences>
        <Consequence outcome={<Trans>Hosted spaces will stop</Trans>} />
        <Consequence
          outcome={<Trans>Subscription ends without a refund</Trans>}
        >
          <Trans>
            Your subscription ends at once. The remaining paid time and
            subscription credit are not refunded.
          </Trans>
        </Consequence>
        <Consequence
          outcome={<Trans>Future subscription charges will stop</Trans>}
        >
          <Trans>
            If the payment provider has not confirmed cancellation yet, we will
            say so. Any subscription payment taken after confirmed deletion will
            be refunded in full.
          </Trans>
        </Consequence>
      </Consequences>
    </Collection>
  );
}

function LegalObligationNotice(props: {
  readonly legal: LegalObligation | null;
}): JSX.Element {
  return (
    <Show
      when={props.legal}
      fallback={
        <Narrative purpose="explanation" testId="privacy-no-legal-obligation">
          <Trans>
            There is no legal preservation obligation on this account.
          </Trans>
        </Narrative>
      }
    >
      {(legal) => (
        <Section purpose="description">
          <Narrative purpose="label">
            <Trans>This obligation applies to your account</Trans>
          </Narrative>
          <Alert
            severity="neutral"
            dataSet={{ testid: 'privacy-legal-obligation' }}
          >
            {legal().purpose}: {legal().endCondition}
          </Alert>
        </Section>
      )}
    </Show>
  );
}

function RetentionNotices(props: {
  readonly legal: LegalObligation | null;
}): JSX.Element {
  return (
    <Collection
      scope="directory"
      title={<Trans>Data retention and legal obligations</Trans>}
    >
      <Consequences testId="privacy-retention">
        <Consequence
          outcome={<Trans>Payment records are kept for 7 years</Trans>}
        >
          <Trans>
            We retain only minimum payment evidence for accounting and disputes
            for 7 years after payment. It cannot restore your account or
            subscription.
          </Trans>
        </Consequence>
        <Consequence
          outcome={<Trans>A legal obligation can keep specific data</Trans>}
        >
          <Trans>
            A specific legal preservation obligation may retain only the
            information it covers until that obligation ends. Preserved
            information cannot restore a profile or be used to promote the
            product. Any applicable obligation and its end condition will be
            disclosed here.
          </Trans>
        </Consequence>
        <LegalObligationNotice legal={props.legal} />
      </Consequences>
    </Collection>
  );
}

/**
 * What deleting the account changes and what is kept, one consequence at a
 * time: each is named in a few words above the full statement.
 */
export function PrivacyExplanation(props: {
  readonly legal: LegalObligation | null;
  readonly onNavigate: (href: string) => void;
}): JSX.Element {
  return (
    <Section purpose="workflow" testId="privacy-consequences">
      <DeletionChanges onNavigate={props.onNavigate} />
      <SpacesAndPayments />
      <RetentionNotices legal={props.legal} />
    </Section>
  );
}

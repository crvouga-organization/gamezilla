import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Heading, Narrative } from '@pkgs/ui-root-client-ts/semantic-content';

import { StackVertical } from '@pkgs/ui-root-client-ts/stack';

import type { JSX } from '@solidjs/web';

function DeletionChanges(): JSX.Element {
  return (
    <>
      <Heading purpose="topic">
        <Trans>What deletion changes</Trans>
      </Heading>
      <Narrative purpose="explanation">
        <Trans>
          Account deletion is permanent. Every device will be signed out,
          including offline devices when they reconnect. Signing in later starts
          a new account.
        </Trans>
      </Narrative>
      <Narrative purpose="explanation">
        <Trans>
          You can take a personal-data export before deleting the account. Your
          profile, friends, progress and preferences will be erased within 30
          days.
        </Trans>
      </Narrative>
    </>
  );
}

function SpacesAndPayments(): JSX.Element {
  return (
    <>
      <Heading purpose="topic">
        <Trans>Spaces and membership payments</Trans>
      </Heading>
      <Narrative purpose="explanation">
        <Trans>
          Hosted spaces will stop. If you have Plus, Plus ends at once: the
          remaining paid time and Plus credit are not refunded. Future
          membership charges will stop. If the payment provider has not
          confirmed cancellation yet, we will say so. Any membership payment
          taken after confirmed deletion will be refunded in full.
        </Trans>
      </Narrative>
    </>
  );
}

function RetentionNotices(props: {
  readonly legalNotice?: JSX.Element;
}): JSX.Element {
  return (
    <StackVertical gap="sm" testId="privacy-retention">
      <Heading purpose="topic">
        <Trans>Data retention and legal obligations</Trans>
      </Heading>
      <Narrative purpose="explanation">
        <Trans>
          We retain only minimum payment evidence for accounting and disputes
          for 7 years after payment. It cannot restore your account or
          membership.
        </Trans>
      </Narrative>
      <Narrative purpose="explanation">
        <Trans>
          A specific legal preservation obligation may retain only the
          information it covers until that obligation ends. Preserved
          information cannot restore a profile or be used to promote the
          product. Any applicable obligation and its end condition will be
          disclosed here.
        </Trans>
      </Narrative>
      <Narrative purpose="explanation">
        <Trans>
          There is no legal preservation obligation on this account unless one
          is listed below.
        </Trans>
      </Narrative>
      {props.legalNotice}
    </StackVertical>
  );
}

export function PrivacyExplanation(props: {
  readonly legalNotice?: JSX.Element;
}): JSX.Element {
  return (
    <StackVertical gap="md" testId="privacy-consequences">
      <DeletionChanges />
      <SpacesAndPayments />
      <RetentionNotices legalNotice={props.legalNotice} />
    </StackVertical>
  );
}

import { Trans } from '@platform/lingui-solid-client/macro';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Milestone } from '@platform/ui-semantic-client/semantic-surface';
import { useAccessContent } from '@product/permissions-client/access-content';
import type { OfferBenefit } from '@product/permissions-shared/decide-for-actor';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { For } from 'solid-js';

export function OfferWelcomeModal(props: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly benefits: readonly OfferBenefit[];
}): JSX.Element {
  const copy = useAccessContent();
  return (
    <Milestone
      visible={props.open}
      title={copy.welcomeTitle()}
      onContinue={props.onClose}
      continueLabel={<Trans>Continue</Trans>}
      continueId={Handles.billingOfferWelcomeContinue}
      dataSet={{ testid: Handles.billingOfferWelcome }}
    >
      <Narrative purpose="body">{copy.welcomeBody()}</Narrative>
      <For each={props.benefits}>
        {(benefit) => (
          <Narrative purpose="explanation">{copy.benefit(benefit)}</Narrative>
        )}
      </For>
    </Milestone>
  );
}

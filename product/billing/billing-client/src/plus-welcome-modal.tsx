import { Trans } from '@platform/lingui-solid-client/macro';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Milestone } from '@platform/ui-semantic-client/semantic-surface';
import { useMembershipName } from '@product/permissions-client/unlock-copy';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { For } from 'solid-js';
import { MembershipBenefitText } from './membership-benefit-text';
import type { MembershipBenefit } from './membership-benefits';

export function PlusWelcomeModal(props: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly benefits: readonly MembershipBenefit[];
}): JSX.Element {
  const name = useMembershipName();
  return (
    <Milestone
      visible={props.open}
      title={<Trans>Welcome, {name()}!</Trans>}
      onContinue={props.onClose}
      continueLabel={<Trans>Continue</Trans>}
      continueId={Handles.billingPlusWelcomeContinue}
      dataSet={{ testid: Handles.billingPlusWelcome }}
    >
      <Narrative purpose="body">
        <Trans>Thanks for helping everyone play for free without ads.</Trans>
      </Narrative>
      <For each={props.benefits}>
        {(benefit) => (
          <Narrative purpose="explanation">
            <MembershipBenefitText benefit={benefit} />
          </Narrative>
        )}
      </For>
    </Milestone>
  );
}

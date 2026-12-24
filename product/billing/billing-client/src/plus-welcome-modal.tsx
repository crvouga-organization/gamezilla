import { PRODUCT_NAME } from '@product/product-identity-shared/product-identity';
import { Handles } from '@product/test-ids-shared/handles';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Milestone } from '@platform/ui-semantic-client/semantic-surface';

import type { JSX } from '@solidjs/web';

export function PlusWelcomeModal(props: {
  readonly open: boolean;
  readonly onClose: () => void;
}): JSX.Element {
  const productName = PRODUCT_NAME;
  return (
    <Milestone
      visible={props.open}
      title={<Trans>Welcome to Plus</Trans>}
      onContinue={props.onClose}
      continueLabel={<Trans>Continue</Trans>}
      continueId={Handles.billingPlusWelcomeContinue}
      dataSet={{ testid: Handles.billingPlusWelcome }}
    >
      <Narrative purpose="body">
        <Trans>You're a Plus member. Here's what you can do now.</Trans>
      </Narrative>
      <Narrative purpose="explanation">
        <Trans>
          Unlimited access to {productName} servers, and as many spaces as you
          like at once.
        </Trans>
      </Narrative>
      <Narrative purpose="explanation">
        <Trans>
          Everything in the free plan, synced across your devices. Manage or
          cancel anytime from the billing portal.
        </Trans>
      </Narrative>
    </Milestone>
  );
}

import { PRODUCT_NAME } from '@libs/product-identity-shared-ts/product-identity';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { VictoryArt } from '@pkgs/ui-root-client-ts/illustration';
import { ModalBackdrop } from '@pkgs/ui-root-client-ts/modal-backdrop';
import { ModalContent } from '@pkgs/ui-root-client-ts/modal-content';
import {
  ModalBody,
  ModalButton,
  ModalFooter,
  ModalHeader,
} from '@pkgs/ui-root-client-ts/modal-parts';
import { ModalRoot } from '@pkgs/ui-root-client-ts/modal-root';
import { Narrative } from '@pkgs/ui-root-client-ts/semantic-content';
import { StackVertical } from '@pkgs/ui-root-client-ts/stack';

import type { JSX } from '@solidjs/web';

export function PlusWelcomeModal(props: {
  readonly open: boolean;
  readonly onClose: () => void;
}): JSX.Element {
  const productName = PRODUCT_NAME;
  return (
    <ModalRoot
      visible={props.open}
      onRequestClose={() => props.onClose()}
      stackId="plus-welcome"
      dataSet={{ testid: Handles.billingPlusWelcome }}
    >
      <ModalBackdrop onClick={() => props.onClose()}>
        <ModalContent size="small">
          <ModalHeader title={<Trans>Welcome to Plus</Trans>} />
          <ModalBody>
            <StackVertical gap="sm">
              <StackVertical align="center" paddingBottom="sm">
                <VictoryArt size="2xl" />
              </StackVertical>
              <Narrative purpose="body">
                <Trans>You're a Plus member. Here's what you can do now.</Trans>
              </Narrative>
              <Narrative purpose="explanation">
                <Trans>
                  Unlimited access to {productName} servers, and as many spaces
                  as you like at once.
                </Trans>
              </Narrative>
              <Narrative purpose="explanation">
                <Trans>
                  Everything in the free plan, synced across your devices.
                  Manage or cancel anytime from the billing portal.
                </Trans>
              </Narrative>
            </StackVertical>
          </ModalBody>
          <ModalFooter>
            <ModalButton
              label={<Trans>Continue</Trans>}
              onClick={() => props.onClose()}
              dataSet={{ testid: Handles.billingPlusWelcomeContinue }}
            />
          </ModalFooter>
        </ModalContent>
      </ModalBackdrop>
    </ModalRoot>
  );
}

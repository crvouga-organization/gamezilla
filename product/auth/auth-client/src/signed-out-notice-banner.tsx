import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import { Interruption } from '@platform/ui-semantic-client/semantic-session';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

import { useSignInModal } from './auth-modals-context';
import { useSignedOutNotice } from './signed-out-notice';

export type SignedOutNoticeBannerViewProps = {
  /** This device's sign-in ended and the notice is not dismissed. */
  readonly visible: boolean;
  /** Changes made here that had not been shared when sign-in ended. */
  readonly unshared: number;
  readonly onDismiss: () => void;
  readonly onSignIn: () => void;
};

/**
 * The top banner after this device was signed out from elsewhere or its
 * sign-in ran out, presentational: what happened, whether unshared changes
 * were lost, and Sign in. `SignedOutNoticeBanner` reads the stored notice.
 */
export function SignedOutNoticeBannerView(
  props: SignedOutNoticeBannerViewProps
): JSX.Element {
  const { t } = useLingui();
  return (
    <Interruption
      cause="sign-in-expired"
      visible={props.visible}
      onDismiss={() => props.onDismiss()}
      title={
        props.unshared > 0
          ? t`Unsent changes were lost`
          : t`You were signed out on this device`
      }
      message={
        <Show
          when={props.unshared > 0}
          fallback={
            <Trans>
              Your sign-in here ended, from another device or because it ran
              out. Sign in again to carry on.
            </Trans>
          }
        >
          <Phrase purpose="citation" update="urgent">
            <Trans>
              You were signed out on this device. Signing in again won't restore
              changes that hadn't synced.
            </Trans>
          </Phrase>
        </Show>
      }
      recovery={t`Sign in`}
      onRecover={() => props.onSignIn()}
      recoveryDataSet={{ testid: Handles.signedOutNoticeSignIn }}
      dataSet={{
        testid: Handles.signedOutNotice,
        unshared: props.unshared > 0 ? 'not-kept' : 'none',
      }}
    />
  );
}

export function SignedOutNoticeBanner(): JSX.Element {
  const { notice, dismiss } = useSignedOutNotice();
  const { open: openSignIn } = useSignInModal();
  return (
    <SignedOutNoticeBannerView
      visible={notice() !== null}
      unshared={notice()?.unshared ?? 0}
      onDismiss={() => void dismiss()}
      onSignIn={openSignIn}
    />
  );
}

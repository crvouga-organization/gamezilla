import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import { Interruption } from '@platform/ui-semantic-client/semantic-session';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';

import { useSignInModal } from './auth-modals-context';
import { useSignedOutNotice } from './signed-out-notice';

export type SignedOutNoticeBannerViewProps = {
  /** This device's sign-in ended and the notice is not dismissed. */
  readonly visible: boolean;
  /** Unsent changes at sign-out, or null when this device couldn't check. */
  readonly unshared: number | null;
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
  const status = () => {
    if (props.unshared === null) return 'unknown';
    return props.unshared > 0 ? 'not-kept' : 'none';
  };
  const title = () => {
    if (status() === 'unknown') return t`Couldn't check for unsent changes`;
    if (status() === 'not-kept') return t`Unsent changes were lost`;
    return t`You were signed out on this device`;
  };
  return (
    <Interruption
      cause="sign-in-expired"
      visible={props.visible}
      onDismiss={() => props.onDismiss()}
      title={title()}
      message={
        <Switch
          fallback={
            <Trans>
              Your sign-in here ended, from another device or because it ran
              out. Sign in again to carry on.
            </Trans>
          }
        >
          <Match when={status() === 'unknown'}>
            <Phrase purpose="citation" update="urgent">
              <Trans>
                You were signed out on this device. Saved changes may sync when
                you sign in again. Check your latest changes then.
              </Trans>
            </Phrase>
          </Match>
          <Match when={status() === 'not-kept'}>
            <Phrase purpose="citation" update="urgent">
              <Trans>
                You were signed out on this device. Signing in again won't
                restore changes that hadn't synced.
              </Trans>
            </Phrase>
          </Match>
        </Switch>
      }
      recovery={t`Sign in`}
      onRecover={() => props.onSignIn()}
      recoveryDataSet={{ testid: Handles.signedOutNoticeSignIn }}
      dataSet={{
        testid: Handles.signedOutNotice,
        unshared: status(),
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
      unshared={notice()?.unshared ?? null}
      onDismiss={() => void dismiss()}
      onSignIn={openSignIn}
    />
  );
}

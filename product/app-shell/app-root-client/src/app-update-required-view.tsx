import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Interruption } from '@platform/ui-semantic-client/semantic-session';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';

export type AppUpdateRequiredBannerViewProps = {
  /** Shown while the product refuses this version and it is not dismissed. */
  readonly visible: boolean;
  readonly onDismiss: () => void;
  readonly onUpdate: () => void;
};

/**
 * Top banner asking the person to update when the product no longer accepts
 * this version, presentational. Nothing local is lost. `AppUpdateRequiredBanner`
 * follows the sync status and reloads.
 */
export function AppUpdateRequiredBannerView(
  props: AppUpdateRequiredBannerViewProps
): JSX.Element {
  const { t } = useLingui();
  return (
    <Interruption
      cause="update-required"
      visible={props.visible}
      onDismiss={() => props.onDismiss()}
      title={t`Update the app`}
      message={
        <Trans>
          This version of the app is out of date. Update it to keep playing with
          others — everything you did is kept.
        </Trans>
      }
      recovery={t`Update`}
      onRecover={() => props.onUpdate()}
      dataSet={{ testid: Handles.appUpdateRequired }}
    />
  );
}

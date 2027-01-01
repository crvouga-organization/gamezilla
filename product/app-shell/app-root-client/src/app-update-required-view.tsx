import { useLingui } from '@platform/lingui-solid-client/macro';
import { Interruption } from '@platform/ui-semantic-client/semantic-session';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import type { UpdateState } from './use-game-update';

export type AppUpdateRequiredBannerViewProps = {
  readonly visible: boolean;
  readonly state?: UpdateState | 'temporary';
  readonly temporaryStorage?: boolean;
  readonly onDismiss: () => void;
  readonly onUpdate: () => void;
};

/** Tell players when they must update the app to continue. */
export function AppUpdateRequiredBannerView(
  props: AppUpdateRequiredBannerViewProps
): JSX.Element {
  const { t } = useLingui();
  const title = () => {
    if (props.state === 'temporary')
      return t`This device can’t save your progress`;
    if (props.state === 'failed') return t`Couldn’t update the app`;
    if (props.state === 'updating') return t`Getting the update`;
    return t`Update the app`;
  };
  const message = () => {
    if (props.state === 'temporary')
      return t`Keep this tab open. Closing or reloading it loses changes that haven’t synced.`;
    if (props.state === 'updating')
      return t`Keep this tab open. The app will reload when the update is ready.`;
    if (props.temporaryStorage)
      return props.state === 'failed'
        ? t`Check your connection before trying again. Updating loses changes that haven’t synced.`
        : t`Update to play with others. This device can’t save your progress. Updating loses changes that haven’t synced.`;
    if (props.state === 'failed')
      return t`Check your connection or try again in a moment. Your saved games are still here.`;
    return t`Update to keep playing with others. Your saved games will be here when the app reopens.`;
  };
  const action = () => {
    if (props.state === 'temporary') return t`Keep playing`;
    if (props.state === 'failed') return t`Try again`;
    return t`Update`;
  };
  return (
    <Interruption
      cause={
        props.state === 'temporary' ? 'temporary-storage' : 'update-required'
      }
      visible={props.visible}
      onDismiss={() => props.onDismiss()}
      title={title()}
      message={message()}
      recovery={action()}
      recovering={props.state === 'updating'}
      onRecover={() => props.onUpdate()}
      dataSet={
        props.state === 'temporary' ? {} : { testid: Handles.appUpdateRequired }
      }
    />
  );
}

import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import {
  useLocalSearchParams,
  useRouter,
} from '@platform/ui-semantic-client/semantic-navigation';
import { useLiveSocket } from '@product/app-env-client/server-need';
import { useMyId } from '@product/auth-client/use-current-user';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { JSX } from '@solidjs/web';
import { createMemo, onCleanup, Show } from 'solid-js';
import { usePrivacyActionAccess } from './privacy-action-access';
import { type PrivacyRoute, privacyRoute } from './privacy-route';
import { PrivacyScreenView } from './privacy-screen-view';
import { useAccountDeletion } from './use-account-deletion';
import { useAccountPrivacy } from './use-account-privacy';
import { useExportChoice } from './use-export-choice';
import { useExportDownload } from './use-export-download';
import { useOptionalDenialView } from './use-optional-denial-view';

/** A query-only navigation must also dispose of the previous confirmations. */
export function PrivacyScreen(): JSX.Element {
  const params = useLocalSearchParams();
  const route = createMemo(() => privacyRoute(params()));
  return (
    <Show when={route()} keyed>
      {(destination) => <PrivacyWorkflow route={destination} />}
    </Show>
  );
}

function useDeletionWithReceipt(router: ReturnType<typeof useRouter>) {
  const active = useScreenActive();
  let mounted = true;
  onCleanup(() => {
    mounted = false;
  });
  return useAccountDeletion(() => {
    if (mounted && active()) router.replace('/profile/privacy?task=receipt');
  });
}

function usePrivacyUpdates(
  route: PrivacyRoute,
  deletion: ReturnType<typeof useAccountDeletion>
) {
  const active = useScreenActive();
  const myId = useMyId();
  useLiveSocket('account-privacy', () => {
    if (!active()) return false;
    if (route.task === 'export')
      return !route.accountId || route.accountId === myId();
    return (
      route.task === 'receipt' && !deletion.receipt()?.cancellationComplete
    );
  });
}

function PrivacyWorkflow(props: { readonly route: PrivacyRoute }): JSX.Element {
  const router = useRouter();
  const myId = useMyId();
  const privacy = useAccountPrivacy();
  const exportAccess = usePrivacyActionAccess(
    PERMISSION.profileExportData,
    'privacy-export-access'
  );
  const deletionAccess = usePrivacyActionAccess(
    PERMISSION.profileDeleteAccount,
    'privacy-delete-access'
  );
  const exportChoice = useExportChoice(privacy.row);
  const download = useExportDownload(
    privacy.row,
    () => props.route.accountId ?? myId(),
    () => (props.route.task === 'export' ? exportChoice.phase() : 'none'),
    exportChoice.denial
  );
  const deletion = useDeletionWithReceipt(router);
  usePrivacyUpdates(props.route, deletion);
  const deletionDenial = useOptionalDenialView(
    deletion.denial,
    'privacy-delete-denial'
  );
  const loading = () =>
    props.route.task === 'privacy' || props.route.task === 'receipt'
      ? deletion.receiptsLoading()
      : privacy.isLoading() || deletion.isLoading();
  return (
    <PrivacyScreenView
      task={props.route.task}
      fromAccount={props.route.fromAccount}
      onNavigate={router.push}
      status={loading() ? 'loading' : 'ready'}
      row={privacy.row()}
      exportPhase={exportChoice.phase()}
      exportAccess={exportAccess()}
      deletionAccess={deletionAccess()}
      exportDenial={exportChoice.denial()}
      replacingExport={exportChoice.replacing()}
      download={download()}
      deletionConfirming={deletion.confirming()}
      deletionDenial={deletionDenial()}
      deletionReceipt={
        props.route.task === 'delete'
          ? deletion.reviewReceipt()
          : deletion.receipt()
      }
      onRequestExport={exportChoice.request}
      onReviewReplaceExport={exportChoice.reviewReplace}
      onCancelReplaceExport={exportChoice.cancelReplace}
      onReviewDelete={deletion.review}
      onCancelDelete={deletion.cancel}
      onConfirmDelete={deletion.confirm}
    />
  );
}

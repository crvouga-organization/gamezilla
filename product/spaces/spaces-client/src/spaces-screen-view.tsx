import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import type { Creation } from '@platform/ui-semantic-client/semantic-page';
import { Directory } from '@platform/ui-semantic-client/semantic-page';
import { Alerts } from '@platform/ui-semantic-client/semantic-state';
import type {
  SpaceCardData,
  SpaceCardQuickActions,
} from '@product/collab-ui-client/space-directory';
import { OpeningHandles as Handles } from '@product/test-ids-shared/opening-handles';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import type { SpacesFilter, SpacesLobbyStatus } from './spaces-lobby-view';
import { preloadSpacesList, SpacesLobbyView } from './spaces-lobby-view';

export { preloadSpacesList };

export type SpacesScreenViewProps = {
  /** `loading` until local data and both lobby reads have answered. */
  readonly status: SpacesLobbyStatus;
  /** Live spaces the viewer hosts; shown as "Hosting N spaces" when any. */
  readonly hostedCount: number;
  /** Spaces associated with the viewer, open-on-this-device first. */
  readonly spaces: readonly SpaceCardData[];
  /** Legacy prop retained for callers; Spaces never renders filter tabs. */
  readonly filter?: SpacesFilter | undefined;
  readonly onFilterChange?: ((filter: SpacesFilter) => void) | undefined;
  readonly renderGames?: (() => JSX.Element) | undefined;
  readonly showDiscover?: boolean | undefined;
  /** A refused start / stop / leave, floated over the lobby. */
  readonly notice?: JSX.Element;
  readonly accountAction?: JSX.Element;
  readonly recommended?: JSX.Element | undefined;
  readonly onStartSpace: Creation['operation'];
  readonly onStartWithMode?: ((modeId: string) => void) | undefined;
  readonly openingMode?: string | undefined;
  readonly onOpenSpace: (spaceId: string) => void;
  readonly onPlayNow?: (() => void) | undefined;
  /** Quick actions shown on each space card (Close, Rename, Copy link). */
  readonly cardActions?: SpaceCardQuickActions | undefined;
  readonly wrapLobby?:
    | ((renderLobby: () => JSX.Element) => JSX.Element)
    | undefined;
};

/**
 * `/` (the Spaces tab), presentational: dead-simple grid of the viewer's
 * spaces and the "New space" action.
 */
export function SpacesScreenView(props: SpacesScreenViewProps): JSX.Element {
  const { t } = useLingui();
  const primaryAction = createMemo(
    (): Creation => ({
      available: true,
      labels: {
        idle: t`New space`,
        loading: t`Opening…`,
        error: t`Couldn't open`,
      },
      operation: () => props.onStartSpace(),
      result: 'joined-space',
      dataSet: { testid: Handles.spaceStart },
    })
  );
  const renderLobby = (): JSX.Element => (
    <SpacesLobbyView
      status={props.status}
      hostedCount={props.hostedCount}
      spaces={props.spaces}
      onOpenSpace={props.onOpenSpace}
      onStartWithMode={props.onStartWithMode}
      openingMode={props.openingMode}
      cardActions={props.cardActions}
    />
  );
  return (
    <Directory
      route="spaces"
      trail={[{ name: <Trans>Spaces</Trans> }]}
      creation={primaryAction()}
    >
      <Alerts scope="session" lifetime="event">
        {props.notice}
      </Alerts>
      {props.wrapLobby ? props.wrapLobby(renderLobby) : renderLobby()}
    </Directory>
  );
}

import { OpeningHandles as Handles } from '@libs/test-ids-shared-ts/opening-handles';
import type {
  SpaceCardData,
  SpaceCardQuickActions,
} from '@pkgs/collab-ui-client-ts/space-directory';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import type { Creation } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Directory } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Alerts } from '@pkgs/ui-semantic-client-ts/semantic-state';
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
  /** Spaces to show, open-on-this-device first. */
  readonly spaces: readonly SpaceCardData[];
  /** Selected filter chip (`Active`, `Discover`, `Stopped`). */
  readonly filter?: SpacesFilter | undefined;
  readonly onFilterChange?: ((filter: SpacesFilter) => void) | undefined;
  readonly stoppedCount?: number | undefined;
  readonly showDiscover?: boolean | undefined;
  readonly showStopped?: boolean | undefined;
  /** Spaces the viewer hosted that have stopped, shown under Stopped. */
  readonly stopped?: JSX.Element | undefined;
  /** A refused start / stop / leave, floated over the lobby. */
  readonly notice?: JSX.Element;
  /** The games to play now, above the viewer's spaces. */
  readonly play?: JSX.Element | undefined;
  /** Sign-in or profile-completion prompt shown under the active lobby content. */
  readonly accountAction?: JSX.Element;
  readonly recommended?: JSX.Element | undefined;
  readonly onStartSpace: Creation['operation'];
  readonly onOpenSpace: (spaceId: string) => void;
  /** Quick actions shown on each space card (Stop, Leave, Rename, Copy link). */
  readonly cardActions?: SpaceCardQuickActions | undefined;
  readonly wrapLobby?:
    | ((renderLobby: () => JSX.Element) => JSX.Element)
    | undefined;
};

/**
 * `/` (the Spaces tab), presentational: the lobby with its loading, empty
 * and populated states and the "New space" action. `SpacesScreen` wires it
 * to local data, space creation and navigation.
 */
export function SpacesScreenView(props: SpacesScreenViewProps): JSX.Element {
  const { t } = useLingui();

  const primaryAction = createMemo(
    (): Creation => ({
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
      filter={props.filter}
      onFilterChange={props.onFilterChange}
      stoppedCount={props.stoppedCount}
      showDiscover={props.showDiscover}
      showStopped={props.showStopped}
      stopped={props.stopped}
      recommended={props.recommended}
      play={props.play}
      accountAction={props.accountAction}
      onOpenSpace={props.onOpenSpace}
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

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
import {
  preloadSpacesList,
  SpacesLobbyView,
  useSpacesFilter,
} from './spaces-lobby-view';

export { preloadSpacesList };

export type SpacesScreenViewProps = {
  /** `loading` until local data and both lobby reads have answered. */
  readonly status: SpacesLobbyStatus;
  /** Live spaces the viewer hosts; shown as "Hosting N spaces" when any. */
  readonly hostedCount: number;
  /** Spaces to show, open-on-this-device first. */
  readonly spaces: readonly SpaceCardData[];
  /** Selected lobby tab. */
  readonly filter?: SpacesFilter | undefined;
  readonly onFilterChange?: ((filter: SpacesFilter) => void) | undefined;
  readonly renderGames?: (() => JSX.Element) | undefined;
  readonly showDiscover?: boolean | undefined;
  /** A refused start / stop / leave, floated over the lobby. */
  readonly notice?: JSX.Element;
  /** Sign-in or profile-completion prompt shown under the active lobby content. */
  readonly accountAction?: JSX.Element;
  readonly recommended?: JSX.Element | undefined;
  readonly onStartSpace: Creation['operation'];
  readonly onOpenSpace: (spaceId: string) => void;
  /** Starts a game at once; offered only while there is no space to list. */
  readonly onPlayNow: () => void;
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
  const { currentFilter, chooseFilter } = useSpacesFilter(props);
  const primaryAction = createMemo(
    (): Creation => ({
      available: currentFilter() === 'active',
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
      filter={currentFilter()}
      onFilterChange={chooseFilter}
      renderGames={props.renderGames}
      showDiscover={props.showDiscover}
      recommended={props.recommended}
      accountAction={props.accountAction}
      onOpenSpace={props.onOpenSpace}
      onPlayNow={props.onPlayNow}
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

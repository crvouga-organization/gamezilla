import { t } from '@lingui/core/macro';
import { TurnActions } from '@platform/game-ui-client/game-command';
import { OpponentSearch } from '@platform/game-ui-client/game-subject';
import { Players, WaitingSeat } from '@platform/game-ui-client/participants';
import { Trans } from '@platform/lingui-solid-client/macro';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import {
  type MultiplayerPlaceFrame,
  MultiplayerStagePlace,
} from './multiplayer-place-frame';
import type { MultiplayerSearchBoard } from './multiplayer-search-board';
import {
  MultiplayerSearchOutlook,
  type MultiplayerSearchStats,
  type MultiplayerSearchView,
  type MultiplayerSearchYou,
  MultiplayerStopSearch,
  offlineSeatLabel,
  SearchSeat,
  searchStatItems,
  WaitingDescriptionSlot,
  WaitingElapsed,
  WaitingRange,
  waitingSeatLabel,
} from './multiplayer-waiting';
import {
  type WaitingCrowd,
  type WaitingHelp,
  WaitingHelpControl,
} from './waiting-help-view';

type SearchingProps = MultiplayerPlaceFrame & {
  readonly search: MultiplayerSearchView;
  readonly devicePending?: boolean;
  readonly onStop: () => Promise<void>;
  /** Who is searching, for their seat in the player rail. */
  readonly you?: MultiplayerSearchYou | undefined;
  /** The game's initial board, rendered behind the searching loading overlay. */
  readonly searchBoard?: MultiplayerSearchBoard | undefined;
  /** Live queue and online stats; `null` while loading, `undefined` when omitted. */
  readonly stats?: MultiplayerSearchStats | null | undefined;
  /** No connection: the search holds still and says it resumes online. */
  readonly offline?: boolean | undefined;
  /** What fills the wait without ending the search. */
  readonly help?: WaitingHelp | undefined;
  /** Who else is waiting, for the words of a slow search. */
  readonly crowd?: WaitingCrowd | null | undefined;
};

function SearchingSeats(props: {
  readonly search: MultiplayerSearchView;
  readonly you?: MultiplayerSearchYou | undefined;
  readonly offline: boolean;
}): JSX.Element {
  return (
    <Players scope="match">
      <Show when={!props.search.watching && props.you}>
        {(you) => (
          <SearchSeat
            you={you()}
            timeControl={props.search.timeControl}
            rating={props.search.rating}
          />
        )}
      </Show>
      <WaitingSeat
        label={
          props.offline ? offlineSeatLabel() : waitingSeatLabel(props.search)
        }
        status={props.offline ? <Trans>Paused</Trans> : <Trans>Matching</Trans>}
        offline={props.offline}
      />
    </Players>
  );
}

function SearchingCommands(props: {
  readonly watching?: boolean | undefined;
  readonly disabled: boolean;
  readonly help: WaitingHelp | undefined;
  readonly onStop: () => Promise<void>;
}): JSX.Element {
  return (
    <Show when={!props.watching}>
      <TurnActions scope="session" name={t`Search actions`}>
        <WaitingHelpControl help={props.help} />
        <MultiplayerStopSearch
          disabled={props.disabled}
          onStop={props.onStop}
        />
      </TurnActions>
    </Show>
  );
}

function SearchingOutlook(props: {
  readonly searching: SearchingProps;
  readonly offline: boolean;
}): JSX.Element {
  return (
    <Show when={!props.offline && !props.searching.search.watching}>
      <MultiplayerSearchOutlook
        search={props.searching.search}
        crowd={props.searching.crowd ?? null}
        practice={props.searching.help?.practice?.standing ?? null}
      />
    </Show>
  );
}

/**
 * A search under way, using the same play-screen frame as live matches:
 * the game's board in its loading state on the left and the match sidebar
 * on the right holding the game heading and stakes, the seats, live search
 * status and timer, queue/online stats, search details, and Stop searching
 * at the foot of the sidebar.
 */
export function MultiplayerSearchingView(props: SearchingProps): JSX.Element {
  const offline = (): boolean => props.offline === true;
  return (
    <MultiplayerStagePlace
      stage={props.stage}
      clock={props.search.timeControl ?? undefined}
      target={props.search.timeControl === null ? t`Untimed` : undefined}
      stakes={props.search.stakes}
      title={props.search.gameName}
    >
      <OpponentSearch
        gameId={props.search.gameId}
        state={offline() ? 'offline' : 'waiting'}
        seats={props.search.players}
        notices={props.notices}
        board={
          props.searchBoard
            ? {
                field: props.searchBoard.field,
                content: props.searchBoard.board,
                live: props.searchBoard.live,
              }
            : undefined
        }
        players={
          <SearchingSeats
            search={props.search}
            you={props.you}
            offline={offline()}
          />
        }
        elapsed={<WaitingElapsed search={props.search} offline={offline()} />}
        detail={
          <Show when={props.search.range}>
            {(range) => <WaitingRange range={range()} />}
          </Show>
        }
        stats={offline() ? undefined : searchStatItems(props.stats)}
        description={
          <WaitingDescriptionSlot search={props.search} offline={offline()} />
        }
        outlook={<SearchingOutlook searching={props} offline={offline()} />}
        commands={
          <SearchingCommands
            watching={props.search.watching}
            help={props.help}
            disabled={offline() || props.devicePending === true}
            onStop={props.onStop}
          />
        }
      />
    </MultiplayerStagePlace>
  );
}

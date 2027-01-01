import { t } from '@lingui/core/macro';
import { createSteadySignal } from '@platform/clock-client/steady';
import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Action,
  type Continuation,
  useContinuation,
} from '@platform/ui-semantic-client/semantic-action';
import { TurnActions } from '@product/game-ui-client/game-command';
import { OpponentSearch } from '@product/game-ui-client/game-subject';
import { Players, WaitingSeat } from '@product/game-ui-client/participants';
import type { JSX } from '@solidjs/web';
import { Show, useContext } from 'solid-js';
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
  offlineSeatLabel,
  SearchSeat,
  searchStatItems,
  WaitingDescriptionSlot,
  WaitingElapsed,
  WaitingRange,
  waitingSeatLabel,
} from './multiplayer-waiting';
import { SearchWarmUpContext } from './search-warm-up';
import { turnLimitText } from './time-control-name';
import {
  type WaitingCrowd,
  type WaitingHelp,
  WaitingHelpControl,
} from './waiting-help-view';

type SearchingProps = MultiplayerPlaceFrame & {
  readonly search: MultiplayerSearchView;
  readonly devicePending?: boolean;
  readonly cancel?: (() => void) | undefined;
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
        status={props.offline ? <Trans>Offline</Trans> : undefined}
        offline={props.offline}
      />
    </Players>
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
      />
    </Show>
  );
}

type WarmUp = {
  readonly start: () => void;
  readonly continuation: Continuation;
};

function SearchActions(
  props: Pick<SearchingProps, 'help' | 'cancel'> & {
    readonly available: boolean;
    readonly warmUp: WarmUp | undefined;
  }
): JSX.Element {
  return (
    <Show
      when={
        props.available &&
        (props.cancel ||
          props.warmUp ||
          props.help?.otherClock ||
          props.help?.otherStakes)
      }
    >
      <TurnActions scope="session" name={t`Search actions`}>
        <Show when={props.cancel}>
          {(cancel) => (
            <Action
              purpose="alternative"
              task="cancel"
              label={<Trans>Cancel</Trans>}
              run={() => cancel()()}
              dataSet={{ testid: 'multiplayer-cancel-search' }}
            />
          )}
        </Show>
        <WaitingHelpControl help={props.help} />
        <Show when={props.warmUp}>
          {(activity) => (
            <Action
              purpose="alternative"
              label={<Trans>Warm up</Trans>}
              name={t`Warm up while we search`}
              continuation={activity().continuation}
              run={activity().start}
              dataSet={{ testid: 'multiplayer-warm-up' }}
            />
          )}
        </Show>
      </TurnActions>
    </Show>
  );
}

/** Keep the queue alive while a personal lesson replaces only its preview. */
export function MultiplayerSearchingView(props: SearchingProps): JSX.Element {
  const lesson = useContext(SearchWarmUpContext);
  const available = () =>
    !props.search.watching && !props.offline && !props.devicePending;
  const offered = () =>
    available() && lesson?.gameId === props.search.gameId ? lesson : null;
  const [active, setActive] = createSteadySignal(
    () => [offered()?.gameId, props.search.timeControl, props.search.stakes],
    () => false
  );
  const continuation = useContinuation();
  const warmUp = { start: () => setActive(true), continuation };
  const close = () => {
    setActive(false);
    continuation.resume();
  };
  return (
    <Show
      when={active() && offered()}
      keyed
      fallback={
        <SearchPreview
          searching={props}
          commands={
            <SearchActions
              available={available()}
              warmUp={offered() ? warmUp : undefined}
              cancel={props.cancel}
              help={props.help}
            />
          }
        />
      }
    >
      {(exercise) => exercise.render(close)}
    </Show>
  );
}

function SearchPreview(props: {
  readonly searching: SearchingProps;
  readonly commands: JSX.Element;
}): JSX.Element {
  const offline = (): boolean => props.searching.offline === true;
  return (
    <MultiplayerStagePlace
      stage={props.searching.stage}
      clock={props.searching.search.timeControl ?? undefined}
      target={
        props.searching.search.timeControl === null
          ? (turnLimitText(props.searching.search.turnSeconds) ?? t`Untimed`)
          : undefined
      }
      stakes={props.searching.search.stakes}
      title={props.searching.search.gameName}
    >
      <OpponentSearch
        gameId={props.searching.search.gameId}
        state={offline() ? 'offline' : 'waiting'}
        seats={props.searching.search.players}
        notices={props.searching.notices}
        board={
          props.searching.searchBoard
            ? {
                field: props.searching.searchBoard.field,
                content: props.searching.searchBoard.board,
              }
            : undefined
        }
        players={
          <SearchingSeats
            search={props.searching.search}
            you={props.searching.you}
            offline={offline()}
          />
        }
        elapsed={
          <WaitingElapsed search={props.searching.search} offline={offline()} />
        }
        detail={
          <Show when={props.searching.search.range}>
            {(range) => <WaitingRange range={range()} />}
          </Show>
        }
        stats={offline() ? undefined : searchStatItems(props.searching.stats)}
        description={
          <WaitingDescriptionSlot
            search={props.searching.search}
            offline={offline()}
          />
        }
        outlook={
          <SearchingOutlook searching={props.searching} offline={offline()} />
        }
        commands={props.commands}
      />
    </MultiplayerStagePlace>
  );
}

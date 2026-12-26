import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import { Career } from '@product/game-ui-client/game-result/completion';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { GameHistoryScreenViewProps } from './game-history-screen-view';

export type SavedGames = {
  active: () => boolean;
  toggle: () => void;
  ready: () => boolean;
  failed: () => boolean;
  loadFailed: () => boolean;
  retry: () => void;
};
export function NoSavedGames() {
  return (
    <Empty
      scope="section"
      subject="history"
      title={<Trans>No saved games here</Trans>}
      body={
        <Trans>
          Open a replay and choose Save game from the replay menu. Bookmarks are
          kept on this device.
        </Trans>
      }
      dataSet={{ testid: 'game-history-saved-empty' }}
    />
  );
}
function SavedGamesControl(props: { bookmarks: SavedGames | undefined }) {
  return (
    <Show when={props.bookmarks}>
      {(saved) => (
        <>
          <Action
            purpose="support"
            scope="item"
            label={
              saved().loadFailed()
                ? t`Retry loading saved games`
                : saved().active()
                  ? t`Show all games`
                  : t`Saved games`
            }
            disabled={!saved().ready()}
            run={() =>
              saved().loadFailed() ? saved().retry() : saved().toggle()
            }
            dataSet={{ testid: 'game-history-saved' }}
          />
          <Show when={saved().failed()}>
            <Narrative purpose="metadata" update="event">
              <Trans>Could not update saved games on this device.</Trans>
            </Narrative>
          </Show>
        </>
      )}
    </Show>
  );
}

export function ArchiveControls(props: {
  onTournaments?: (() => void) | undefined;
  onWeekly: (() => void) | undefined;
}) {
  return (
    <Section purpose="quickActions">
      <Show when={props.onTournaments}>
        <Action
          purpose="support"
          scope="item"
          dataSet={{ testid: 'game-history-tournaments' }}
          label={t`Tournaments`}
          run={() => props.onTournaments?.()}
        />
      </Show>
      <Show when={props.onWeekly}>
        <Action
          purpose="support"
          scope="item"
          dataSet={{ testid: 'game-history-weekly' }}
          label={t`Weekly standings`}
          run={() => props.onWeekly?.()}
        />
      </Show>
    </Section>
  );
}

export function OlderGames(
  props: Pick<GameHistoryScreenViewProps, 'loading' | 'onLoadMore'>
): JSX.Element {
  return (
    <Show when={props.onLoadMore}>
      <Narrative purpose="metadata">
        <Trans>Search and totals cover loaded games only.</Trans>
      </Narrative>
      <Action
        scope="item"
        purpose="support"
        label={props.loading ? t`Loading older games…` : t`Load older games`}
        disabled={props.loading}
        run={() => props.onLoadMore?.()}
        dataSet={{ testid: 'game-history-load-more' }}
      />
    </Show>
  );
}

export function ArchiveSummary(props: {
  history: GameHistoryScreenViewProps;
  ready: boolean;
  searching: boolean;
  totals: GameHistoryScreenViewProps['statistics'];
}) {
  return (
    <>
      <Show
        when={
          props.ready &&
          !props.history.controls.line &&
          !props.history.controls.performance
        }
      >
        <Career
          filtered={props.searching}
          results={props.totals}
          available={!props.history.loading || props.history.records.length > 0}
        />
      </Show>
      <Section purpose="quickActions">
        {props.history.puzzleStats?.()}
        <Show
          when={
            props.history.bookmarks?.active() ||
            props.history.records.length > 0
          }
        >
          <SavedGamesControl bookmarks={props.history.bookmarks} />
        </Show>
      </Section>
    </>
  );
}

export function archiveScrollKey(history: GameHistoryScreenViewProps) {
  const { controls } = history;
  return JSON.stringify([
    'history',
    history.archiveId,
    history.bookmarks?.active(),
    controls.performance,
    controls.line,
    controls.gameType,
    controls.filter,
  ]);
}

export function NoHistory(props: {
  readonly onPlay: GameHistoryScreenViewProps['onPlay'];
  readonly pending: boolean;
}): JSX.Element {
  return (
    <Empty
      read={{ pending: props.pending }}
      scope="section"
      subject="history"
      title={<Trans>No finished games yet</Trans>}
      body={
        <Trans>
          Every game you finish here is kept, with each move to replay.
        </Trans>
      }
      action={
        props.onPlay === undefined
          ? undefined
          : {
              label: <Trans>Play a game</Trans>,
              onClick: props.onPlay,
            }
      }
      dataSet={{ testid: 'game-history-empty' }}
    />
  );
}

export function NoGamesWithResult(props: {
  readonly onShowAll: () => void;
}): JSX.Element {
  return (
    <Empty
      scope="section"
      subject="history"
      title={<Trans>No games with this result</Trans>}
      body={<Trans>Your other finished games are still here.</Trans>}
      action={{
        label: <Trans>Show all games</Trans>,
        onClick: props.onShowAll,
      }}
      dataSet={{ testid: 'game-history-filter-empty' }}
    />
  );
}
